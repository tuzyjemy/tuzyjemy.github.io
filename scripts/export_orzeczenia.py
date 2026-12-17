"""Build the static, browser-safe WSA register from a local Orzeczenia checkout.

Run with the application's Python environment. No Hugo build uses this script.
"""
import argparse
import csv
from collections import Counter
import json
from pathlib import Path
import re
import sqlite3
import sys
import unicodedata
from datetime import date

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "assets/data/orzeczenia.json"
CITIES = {
    "Białymstoku": "Białystok",
    "Bydgoszczy": "Bydgoszcz",
    "Gdańsku": "Gdańsk",
    "Gliwicach": "Gliwice",
    "Gorzowie Wlkp.": "Gorzów Wielkopolski",
    "Kielcach": "Kielce",
    "Krakowie": "Kraków",
    "Lublinie": "Lublin",
    "Łodzi": "Łódź",
    "Olsztynie": "Olsztyn",
    "Opolu": "Opole",
    "Poznaniu": "Poznań",
    "Rzeszowie": "Rzeszów",
    "Szczecinie": "Szczecin",
    "Warszawie": "Warszawa",
    "Wrocławiu": "Wrocław",
}
OUTCOMES = {
    "Pozytywny": "positive",
    "Negatywny": "negative",
    "Bez rozstrzygnięcia": "undecided",
    "Oczekuje na rozstrzygnięcie": "pending",
}
FORMS = {
    "Wyrok": "judgment",
    "Postanowienie": "order",
    "Orzeczenie kończące postępowanie": "closing",
}
SIGNATURE = re.compile(r"[IVX]+ (?:SA[B]?|SO)/[A-Za-zŁł]+ \d+/\d+")
NSA_SIGNATURE = re.compile(r"[IVX]+ (?:OSK|OZ|GSK|GZ|FSK|FZ|OP) \d+/\d+")
# Free text is never taken from analysis JSON or evidence. The previous website
# export is an allow-list for unchanged topics and descriptions, not for results.
UNSAFE = re.compile(
    r"\b[A-ZŁÓŚŹŻĆĄĘŃ]\.(?!\w)|\d{5,}|@|[<>]|(?:\d+[- ]?){8,}|(?:\d{2}[-./]){2}\d{4}|\bHr\b|https?://|\b(?:ul|al|tel)\."
)


def clean(text):
    return " ".join((text or "").split())


def slug(text):
    return re.sub(
        "[^a-z0-9]+",
        "-",
        unicodedata.normalize("NFKD", text.lower().replace("ł", "l"))
        .encode("ascii", "ignore")
        .decode(),
    ).strip("-")


def document(row):
    if not row["url"]:
        return ""
    key = row["source_document_id"]
    if (
        not key
        or not re.fullmatch("[A-F0-9]{10}", key)
        or row["url"] != "https://orzeczenia.nsa.gov.pl/doc/" + key
    ):
        raise ValueError("Unexpected CBOSA reference")
    return key


def subject(s):
    s = s.lower()
    if "niespójnie" in s or "czasow" in s and "stał" in s:
        return "other"
    if "rezyden" in s:
        return "eu"
    if "stał" in s:
        return "permanent"
    if "czasow" in s:
        return "work" if "prac" in s else "temporary"
    return "other"


def public_text(path):
    with path.open(encoding="utf-8-sig", newline="") as stream:
        return {
            (r["sad"], r["sygnatura"], r["data"]): (
                clean(r["rodzaj"]),
                clean(r["opis"]),
            )
            for r in csv.DictReader(stream)
            if r["charakter"] in {"Procesowy", "Merytoryczny"}
        }


def nature(case):
    if case.has_pending_reason_attention or case.raw_wsa_classification not in OUTCOMES:
        return None
    if case.has_procedural_reason and case.raw_wsa_classification in {
        "Negatywny",
        "Oczekuje na rozstrzygnięcie",
    }:
        return "procedure"
    if case.raw_wsa_classification == "Pozytywny" or (
        case.raw_wsa_classification == "Negatywny" and case.has_substantive_reason
    ):
        return "merits"
    return None


def catalog(db, used):
    result = {}
    for row in db.execute(
        """SELECT r.code,r.reason_type,r.description AS original,
    l.language,l.name,l.description FROM outcome_reasons r
    JOIN outcome_reason_localizations l ON l.reason_id=r.id
    WHERE l.language IN ('pl','ru','en') ORDER BY r.code,l.language"""
    ):
        code = row["code"]
        if code not in used:
            continue
        if not re.fullmatch("[a-z][a-z0-9_]*", code):
            raise ValueError("Invalid reason code")
        lang = row["language"]
        fields = [
            clean(row["name"]),
            clean(row["original"] if lang == "pl" else row["description"]),
        ]
        result.setdefault(code, {"type": row["reason_type"]})[lang] = fields
    for lang in ("uk", "be"):
        translations = json.loads(
            (ROOT / f"scripts/reasons.{lang}.json").read_text("utf8")
        )
        for code in used:
            result[code][lang] = translations[code]
    for code in used:
        for lang in ("pl", "ru", "en", "uk", "be"):
            pair = result[code][lang]
            if len(pair) != 2 or not all(pair):
                raise ValueError(f"Missing label for {code} in {lang}")
    return result


def related(reader, case):
    rows = []
    for n in reader.related_cases({"id": case.case_id}):
        if n["court_level"] != "NSA" or n["analysis_status"] == "not_relevant":
            continue
        if (
            n["court_classification"] not in OUTCOMES
            or n["analysis_status"] not in {"completed", "imported"}
            or json.loads(n["review_reasons"] or "[]")
        ):
            continue
        if not NSA_SIGNATURE.fullmatch(n["signature"]):
            raise ValueError("Invalid NSA signature")
        rows.append(
            dict(
                sig=n["signature"],
                date=date.fromisoformat(n["decision_date"]).isoformat(),
                doc=document(n),
                result=OUTCOMES[n["court_classification"]],
                review=n["relation_type"] == "nsa_review"
                and n["decision_date"] >= case.decision_date,
                latest=n["id"] == case.latest_nsa_id,
            )
        )
    return rows


def build(db, app, previous):
    sys.path.insert(0, str(app / "src"))
    from orzeczenia import reporting

    # Database.__init__ performs migrations. Bind only the four SELECT methods
    # used by reporting, on a query-only connection with one consistent snapshot.
    class Reader:
        connection = db
        list_exportable_wsa = reporting.Database.list_exportable_wsa
        case_outcome_reasons = reporting.Database.case_outcome_reasons
        case_has_pending_reason_attention = (
            reporting.Database.case_has_pending_reason_attention
        )
        related_cases = reporting.Database.related_cases

    reader = Reader()
    info = {
        r["id"]: r
        for r in db.execute(
            "SELECT id,source_document_id,url,decision_type,analyzed_at,review_reasons,html_path FROM cases WHERE court_level='WSA'"
        )
    }
    filings = {}
    for row in db.execute(
        """SELECT case_id,json_extract(raw_payload_json,'$."Skarga kasacyjna: N- nie, T - tak"') AS filing
     FROM court_import_records WHERE import_status IN ('imported','duplicate') AND case_id IS NOT NULL"""
    ):
        code = {"T": "filed", "N": "none", None: "unknown"}[row["filing"]]
        if filings.setdefault(row["case_id"], code) != code:
            raise ValueError("Conflicting cassation status")

    courts, items, dates = {}, [], []
    for c in reporting.list_final_cases(reader):
        category = nature(c)
        entry = info[c.case_id]
        if not category or json.loads(entry["review_reasons"] or "[]"):
            continue
        if not SIGNATURE.fullmatch(c.signature):
            raise ValueError("Invalid WSA signature")
        city = CITIES[c.court.split(" ", 2)[2]]
        court = slug(city)
        courts[court] = [c.court, city]
        day = date.fromisoformat(c.decision_date).isoformat()
        uid = f"{court}-{slug(c.signature)}-{day}"
        topic, description = previous.get((c.court, c.signature, day), ("", ""))
        if topic != clean(c.case_kind) or UNSAFE.search(topic):
            topic = ""
        if (
            not topic
            or description != clean(c.outcome_summary)
            or UNSAFE.search(description)
            or description in {"Niekorzystny", "Pozytywny", "Negatywny"}
        ):
            description = ""
        src = "wykaz" if c.case_id in filings else "cbosa"
        doc = document(entry)
        if src == "cbosa" and not doc:
            raise ValueError("Missing source for WSA")
        if src == "wykaz" and doc:
            snapshot = (
                app / "data/documents" / Path(entry["html_path"]).name
            ).read_text("utf8", errors="replace")
            if not all(token in snapshot for token in (c.signature, day, doc)):
                raise ValueError("Unverified secondary source")
        nsa = related(reader, c)
        latest = any(n["latest"] for n in nsa)
        appeal = filings.get(c.case_id, "unknown")
        if nsa:
            appeal = "review" if latest else "related"
        item = dict(
            id=uid,
            date=day,
            court=court,
            sig=c.signature,
            form=FORMS[entry["decision_type"]],
            kind=subject(c.case_kind),
            topic=topic,
            nature=category,
            result=OUTCOMES[c.original_classification],
            reasons=list(c.reason_codes),
            description=description,
            source=src,
            doc=doc,
            appeal=appeal,
            nsa=nsa,
        )
        if latest:
            item.update(final=OUTCOMES[c.final_classification], change=c.nsa_alignment)
        items.append(item)
        dates.append(date.fromisoformat(entry["analyzed_at"][:10]).isoformat())
    if not items or len({r["id"] for r in items}) != len(items):
        raise ValueError("Empty register or duplicate public IDs")
    items.sort(key=lambda r: r["date"], reverse=True)
    used = {code for r in items for code in r["reasons"]}
    return dict(
        items=items, courts=courts, catalog=catalog(db, used), lastAnalyzed=max(dates)
    )


def public_content(data):
    """Compare facts and public wording, ignoring timestamps and export ordering."""
    def record(row):
        return {
            **row,
            "reasons": sorted(row["reasons"]),
            "nsa": sorted(row["nsa"], key=lambda n: (n["date"], n["sig"], n["doc"])),
        }

    return (
        {r["id"]: record(r) for r in data["items"]},
        data["courts"],
        data["catalog"],
    )


def content_update(data, previous):
    """Preserve unknown provenance. Only date a change against a known snapshot."""
    if previous is None:
        return None
    if public_content(data) != public_content(previous):
        return date.today().isoformat()
    # The legacy "updated" field was the last WSA analysis, never an export date.
    stamp = previous.get("contentUpdated")
    return date.fromisoformat(stamp).isoformat() if stamp is not None else None


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--app", type=Path, required=True, help="Local Orzeczenia application root"
    )
    parser.add_argument(
        "--check",
        action="store_true",
        help="Compare the checked-in export without writing",
    )
    args = parser.parse_args()
    app = args.app.resolve()
    previous = public_text(ROOT / "assets/data/orzeczenia.csv")
    db = sqlite3.connect((app / "data/cases.db").as_uri() + "?mode=ro", uri=True)
    try:
        db.row_factory = sqlite3.Row
        db.execute("PRAGMA query_only=ON")
        db.execute("BEGIN")
        data = build(db, app, previous)
    finally:
        db.close()
    existing = OUT.read_text("utf8") if OUT.exists() else None
    snapshot = json.loads(existing) if existing is not None else None
    data["contentUpdated"] = content_update(data, snapshot)
    # Keep one record per line for review. Avoid platform-specific line endings.
    text = (
        json.dumps(data, ensure_ascii=False, separators=(",", ":")).replace(
            '},{"id":', '},\n{"id":'
        )
        + "\n"
    )
    if args.check:
        if existing != text:
            raise SystemExit("Public export is stale")
    elif existing != text:
        OUT.write_text(text, encoding="utf8", newline="\n")
    rows = data["items"]
    print(
        "WSA",
        len(rows),
        "courts",
        len(data["courts"]),
        "categories",
        len(data["catalog"]),
        "last WSA analysis",
        data["lastAnalyzed"],
        "content updated",
        data["contentUpdated"] or "unknown",
    )
    print(
        "Source",
        dict(Counter(r["source"] for r in rows)),
        "NSA",
        dict(Counter(r["appeal"] for r in rows)),
    )
    print(
        "Descriptions",
        sum(bool(r["description"]) for r in rows),
        "topics",
        sum(bool(r["topic"]) for r in rows),
    )


if __name__ == "__main__":
    main()
