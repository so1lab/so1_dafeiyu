"""Receive recommendation-page opens and report aggregate counts in Beijing time."""

import argparse
from collections import deque
from contextlib import closing
from datetime import datetime, timedelta
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
import sqlite3
from threading import Lock
from time import monotonic
from zoneinfo import ZoneInfo


EVENT_PATH = "/v1/events/feed-open"
BEIJING = ZoneInfo("Asia/Shanghai")


def initialize(db_path):
    db_path.parent.mkdir(parents=True, exist_ok=True)
    with closing(sqlite3.connect(db_path)) as db, db:
        db.execute("PRAGMA journal_mode=WAL")
        db.execute("CREATE TABLE IF NOT EXISTS feed_opens (day TEXT PRIMARY KEY, count INTEGER NOT NULL)")


def count_open(db_path, day):
    with closing(sqlite3.connect(db_path, timeout=3)) as db, db:
        db.execute(
            "INSERT INTO feed_opens VALUES (?, 1) "
            "ON CONFLICT(day) DO UPDATE SET count = count + 1",
            (day.isoformat(),),
        )


def report(db_path, today):
    monday = today - timedelta(days=today.weekday())
    first_week = monday - timedelta(weeks=7)
    with closing(sqlite3.connect(db_path)) as db:
        counts = dict(db.execute(
            "SELECT day, count FROM feed_opens WHERE day BETWEEN ? AND ?",
            (first_week.isoformat(), today.isoformat()),
        ))

    def total(start, days):
        return sum(counts.get((start + timedelta(days=i)).isoformat(), 0) for i in range(days))

    daily = []
    for offset in range(13, -1, -1):
        day = today - timedelta(days=offset)
        daily.append(dict(date=day.isoformat(), opens=total(day, 1), partial=day == today))

    weekly = []
    for offset in range(7, -1, -1):
        start = monday - timedelta(weeks=offset)
        weekly.append(dict(week_start=start.isoformat(), opens=total(start, 7), partial=start == monday))
    return dict(timezone="Asia/Shanghai", today=daily[-1], this_week=weekly[-1], daily=daily, weekly=weekly)


class FeedCounterHandler(BaseHTTPRequestHandler):
    def setup(self):
        self.request.settimeout(5)
        super().setup()

    def log_message(self, _format, *_args):
        # The default HTTP log would retain the source address.
        pass

    def reply(self, status):
        self.send_response(status)
        if status != 204:
            self.send_header("Content-Length", "0")
        self.end_headers()

    def do_GET(self):
        self.reply(204 if self.path == "/health" else 404)

    def do_POST(self):
        if self.path != EVENT_PATH:
            self.reply(404)
            return
        if self.headers.get_all("Transfer-Encoding") or self.headers.get_all("Content-Length", ["0"]) != ["0"]:
            self.reply(400)
            return
        if not self.server.accept_event():
            self.reply(429)
            return
        try:
            count_open(self.server.db_path, datetime.now(BEIJING).date())
        except sqlite3.Error:
            self.reply(503)
            return
        self.reply(204)


class FeedCounterServer(ThreadingHTTPServer):
    def __init__(self, port, db_path):
        super().__init__(("127.0.0.1", port), FeedCounterHandler)
        self.db_path = db_path
        self.recent = deque()
        self.recent_lock = Lock()

    def accept_event(self):
        # Limit bursts without looking up or storing a caller's network address.
        with self.recent_lock:
            now = monotonic()
            while self.recent and now - self.recent[0] >= 1:
                self.recent.popleft()
            if len(self.recent) >= 60:
                return False
            self.recent.append(now)
            return True


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("command", choices=["serve", "report"])
    parser.add_argument("--db", type=Path, default=Path("/var/lib/so1-feed-counter/events.sqlite"))
    parser.add_argument("--port", type=int, default=18762)
    args = parser.parse_args()
    if args.command == "report":
        # Reports never become part of the public HTTP service.
        print(json.dumps(report(args.db, datetime.now(BEIJING).date()), ensure_ascii=False, indent=2))
        return
    initialize(args.db)
    with FeedCounterServer(args.port, args.db) as server:
        server.serve_forever()


if __name__ == "__main__":
    main()
