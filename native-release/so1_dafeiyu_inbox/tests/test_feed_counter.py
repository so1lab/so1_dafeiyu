from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timedelta
from http.client import HTTPConnection
from pathlib import Path
import sqlite3
import sys
from tempfile import TemporaryDirectory
from threading import Thread

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "analytics"))
from feed_counter import BEIJING, EVENT_PATH, FeedCounterServer, count_open, initialize, report


with TemporaryDirectory() as temp:
    db_path = Path(temp) / "events.sqlite"
    initialize(db_path)
    with FeedCounterServer(0, db_path) as server:
        thread = Thread(target=server.serve_forever)
        thread.start()

        def request(method, path, body=None):
            conn = HTTPConnection("127.0.0.1", server.server_port, timeout=5)
            try:
                conn.request(method, path, body)
                response = conn.getresponse()
                response.read()
                return response.status
            finally:
                conn.close()

        try:
            assert request("GET", "/health") == 204
            assert request("GET", "/report") == 404
            assert request("GET", EVENT_PATH) == 404
            assert request("POST", EVENT_PATH, b"private payload") == 400
            with ThreadPoolExecutor(max_workers=4) as pool:
                assert list(pool.map(lambda _: request("POST", EVENT_PATH), range(16))) == [204] * 16
        finally:
            server.shutdown()
            thread.join()
    today = datetime.now(BEIJING).date()
    assert report(db_path, today)["today"]["opens"] == 16
    with sqlite3.connect(db_path) as db:
        assert [field[1] for field in db.execute("PRAGMA table_info(feed_opens)")] == ["day", "count"]
    db.close()

    # Beijing Friday 2026-01-02 shares its week with the previous December.
    reference = date(2026, 1, 2)
    count_open(db_path, reference)
    count_open(db_path, reference - timedelta(days=3))
    count_open(db_path, reference - timedelta(days=5))
    details = report(db_path, reference)
    assert details["today"]["opens"] == 1
    assert details["this_week"] == {"week_start": "2025-12-29", "opens": 2, "partial": True}
    assert details["weekly"][-2]["opens"] == 1
print("PASS empty-body endpoint, concurrent counts, no identifiers, and cross-year weekly totals")
