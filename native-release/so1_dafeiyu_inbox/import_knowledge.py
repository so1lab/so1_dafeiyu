"""Build the local knowledge index from archives, Markdown collections and GitHub snapshots."""

import argparse
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
import hashlib
import json
import os
from pathlib import Path, PurePosixPath
import re
import sqlite3
import tempfile
import unicodedata
from urllib.request import Request, urlopen
from zipfile import ZipFile


DOMAINS = {
    'dafeiyu-kb': '大肥鱼手册',
    'dsh-pet-main': 'dsh-pet 上游快照',
    'bicopter-kb': '双旋翼知识库',
}
OWNER_DOMAIN = 'so1-kb'
LOCAL_LIBRARIES = {
    'so1-embedded-kb': 'IoT／嵌入式实作库',
    'so1-agent-engineering-kb': '智能体应用工程库',
    'so1-works-faq-kb': '已发布作品与答疑库',
}
UPSTREAM_DOCS = ('README.md', 'FEATURES.md', 'INSTALL.md', 'CONFIG.md', 'API.md',
                 'CORDIS.md', 'CORDIS-API.md', 'MAKE-YOUR-OWN-PET.md')
GITHUB_LIBRARIES = {
    'github-dsh-pet': ('dsh-pet · GitHub 文档', 'PC2005-cloud/dsh-pet', 'main', UPSTREAM_DOCS),
    'github-so1-dafeiyu': ('SO1 Interactions · GitHub 文档', 'so1lab/dsh-pet-so1-interactions', 'main',
                           ('README.md', 'so1_dafeiyu_inbox/README.md')),
}


def tokenize(value):
    normalized = unicodedata.normalize('NFKC', value).lower()
    for word in re.findall(r'[\u3400-\u9fff]+|[a-z0-9_]+', normalized):
        if '\u3400' <= word[0] <= '\u9fff':
            yield from (word[i:i+2] for i in range(len(word)-1))
        elif len(word) >= 2:
            yield word


def read_text(archive, member):
    if archive.getinfo(member).file_size > 2_000_000:
        raise ValueError(f'资料条目过大：{member}')
    return archive.read(member).decode('utf-8-sig')


def chapters(text, default_title):
    heading = default_title
    lines = []
    fence = ''
    for line in text.splitlines():
        marker = re.match(r'^\s{0,3}(`{3,}|~{3,})', line)
        if marker:
            if not fence:
                fence = marker[1]
            elif marker[1].startswith(fence):
                fence = ''
            lines.append(line)
            continue
        match = re.match(r'^#{1,3}\s+(.+)$', line) if not fence else None
        if match:
            if any(lines):
                yield heading, '\n'.join(lines).strip()
            heading, lines = match[1].strip(), []
        else:
            lines.append(line)
    if any(lines):
        yield heading, '\n'.join(lines).strip()


def local_markdown(folder):
    rows = []
    for file in sorted(folder.rglob('*.md')):
        if file.stat().st_size > 2_000_000:
            raise ValueError(f'资料条目过大：{file}')
        name = file.relative_to(folder).as_posix()
        for title, content in chapters(file.read_text(encoding='utf-8-sig'), file.stem):
            if content:
                rows.append((name, title, content, ''))
    return rows


def download(url):
    request = Request(url, headers={'User-Agent': 'so1-dafeiyu-local-knowledge'})
    with urlopen(request, timeout=16) as response:
        data = response.read(2_000_001)
    if len(data) > 2_000_000:
        raise ValueError('GitHub 文档超过索引大小上限')
    return data.decode('utf-8-sig')


def github_snapshot(repo, branch, documents):
    head = json.loads(download(f'https://api.github.com/repos/{repo}/git/ref/heads/{branch}'))
    sha = head['object']['sha']
    if not re.fullmatch(r'[0-9a-f]{40}', sha):
        raise ValueError('GitHub 未返回有效的提交号')
    base = f'https://raw.githubusercontent.com/{repo}/{sha}'
    upstream = repo == 'PC2005-cloud/dsh-pet'
    version = json.loads(download(f'{base}/dsh-pet/package.json'))['version'] if upstream else branch
    rows = []
    with ThreadPoolExecutor(max_workers=4) as workers:
        files = workers.map(download, (f'{base}/{document}' for document in documents))
        for document, content in zip(documents, files):
            if not upstream and document == 'README.md':
                content = re.sub(r'<!-- BEGIN SO1 INTRO -->.*?<!-- END SO1 INTRO -->', '', content, count=1, flags=re.S)
            content = re.sub(r'!\[[^\]]*\]\([^\n]*?\)|<!--.*?-->', '', content, flags=re.S)
            for heading, text in chapters(content, document):
                if len(text) < 28 or heading in ('相关', '下一步', '运行效果'):
                    continue
                for offset in range(0, len(text), 1000):
                    snippet = text[max(0, offset-95):offset+1000]
                    rows.append((document, heading, snippet, repo))
    return f'{version} · {sha[:7]}', sha, rows


def import_archive(archive, domain):
    if domain != 'dsh-pet-main':
        filename = 'profile.json' if domain == OWNER_DOMAIN else 'knowledge.json'
        metadata = json.loads(read_text(archive, f'{domain}/data/{filename}'))
        version = f"{metadata['version']} · {metadata.get('updated', metadata.get('as_of', ''))}"
        rows = []
        for line in read_text(archive, f'{domain}/data/knowledge.jsonl').splitlines():
            if not line.strip():
                continue
            row = json.loads(line)
            document = PurePosixPath(row['doc'])
            if len(document.parts) != 2 or document.parts[0] != 'docs' or document.suffix != '.md':
                continue
            archive.getinfo(f'{domain}/{document.as_posix()}')
            rows.append((document.as_posix(), row['title'], row['text'], ' '.join(row.get('tags', []))))
        return version, rows

    version = json.loads(read_text(archive, f'{domain}/dsh-pet/package.json'))['version']
    rows = []
    for document in UPSTREAM_DOCS:
        for heading, text in chapters(read_text(archive, f'{domain}/{document}'), document):
            if len(text) < 28:
                continue
            for offset in range(0, len(text), 1550):
                snippet = text[max(0, offset - 110):offset + 1550]
                rows.append((document, heading, snippet, 'dsh-pet upstream 上游 源码'))
    # Keep a navigation index for source questions without loading the source tree into chat.
    prefix = f'{domain}/dsh-pet/src/'
    for folder in ('host', 'client', 'shared'):
        files = sorted(n.removeprefix(f'{domain}/') for n in archive.namelist()
                       if n.startswith(f'{prefix}{folder}/') and n.endswith('.ts')
                       and not n.endswith('.test.ts') and '/tests/' not in n)
        for index in range(0, len(files), 20):
            rows.append((f'dsh-pet/src/{folder}/', f'{folder} 源代码位置', '\n'.join(files[index:index+20]),
                         f'dsh-pet 源码 TypeScript {folder}'))
    return version, rows


def owner_profile(archive):
    profile = json.loads(read_text(archive, 'so1-kb/data/profile.json'))
    identity = profile['identity']
    # Only the stable public-facing fields enter everyday conversation context.
    return {
        'name': identity['name'],
        'aliases': identity['alias'],
        'role': identity['type'],
        'positioning': identity['one_liner'],
        'principle': identity['principle'],
        'directions': [row['name'] for row in profile['content_directions']],
        'contentPrinciples': profile['content_principles'],
        'asOf': profile['as_of'],
    }


def build(source, destination, sync_github=False):
    destination.parent.mkdir(parents=True, exist_ok=True)
    fd, staged = tempfile.mkstemp(prefix='knowledge-', suffix='.sqlite', dir=destination.parent)
    os.close(fd)
    try:
        with closing(sqlite3.connect(staged)) as db, db:
            db.executescript('''
                CREATE TABLE libraries(id TEXT PRIMARY KEY, label TEXT, version TEXT, documents TEXT, passages INTEGER);
                CREATE TABLE passages(id TEXT UNIQUE, domain TEXT, document TEXT, title TEXT, text TEXT);
                CREATE VIRTUAL TABLE search USING fts5(title_words, body_words);
                CREATE TABLE owner_profile(id TEXT PRIMARY KEY, facts TEXT);
                CREATE TABLE github_sources(domain TEXT PRIMARY KEY, repo TEXT, revision TEXT);
            ''')
            report = []

            def store_library(domain, label, version, rows):
                docs = {'data/profile.json'} if domain == OWNER_DOMAIN else set()
                count = 0
                for document, title, text, tags in rows:
                    title, text = title.strip()[:160], text.strip()[:2200]
                    if not title or not text:
                        continue
                    key = hashlib.sha256('\0'.join((domain, document, title, text)).encode()).hexdigest()
                    cursor = db.execute('INSERT OR IGNORE INTO passages VALUES (?, ?, ?, ?, ?)',
                                        (key, domain, document, title, text))
                    if not cursor.rowcount:
                        continue
                    db.execute('INSERT INTO search(rowid,title_words,body_words) VALUES (?,?,?)',
                               (cursor.lastrowid, ' '.join(tokenize(f'{title} {document}')),
                                ' '.join(tokenize(f'{tags} {text}'))))
                    docs.add(document)
                    count += 1
                db.execute('INSERT INTO libraries VALUES (?,?,?,?,?)',
                           (domain, label, version, json.dumps(sorted(docs), ensure_ascii=False), count))
                report.append(dict(label=label, version=version, documents=len(docs), passages=count))

            domains = dict(DOMAINS)
            if (source / (OWNER_DOMAIN + '.zip')).is_file():
                domains[OWNER_DOMAIN] = '守一（SO1）个人知识库'
            for domain, label in domains.items():
                with ZipFile(source / (domain + '.zip')) as archive:
                    version, rows = import_archive(archive, domain)
                    if domain == OWNER_DOMAIN:
                        db.execute('INSERT INTO owner_profile VALUES (?, ?)',
                                   (domain, json.dumps(owner_profile(archive), ensure_ascii=False)))
                store_library(domain, label, version, rows)

            missing_local = []
            for domain, label in LOCAL_LIBRARIES.items():
                folder = source / domain
                if folder.is_dir():
                    rows = local_markdown(folder)
                    if not rows:
                        raise ValueError(f'资料库没有可导入的章节：{folder}')
                    revision = hashlib.sha256(json.dumps(rows, ensure_ascii=False).encode()).hexdigest()[:8]
                    store_library(domain, label, '本地 '+revision, rows)
                else:
                    missing_local.append(domain)

            if sync_github:
                for domain, (label, repo, branch, documents) in GITHUB_LIBRARIES.items():
                    version, sha, rows = github_snapshot(repo, branch, documents)
                    store_library(domain, label, version, rows)
                    db.execute('INSERT INTO github_sources VALUES (?,?,?)', (domain, repo, sha))
            if destination.is_file() and (missing_local or not sync_github):
                # A rebuild from another archive folder retains optional collections and snapshots.
                uri = destination.resolve().as_uri() + '?mode=ro'
                with closing(sqlite3.connect(uri, uri=True)) as old:
                    for domain in missing_local:
                        library = old.execute('SELECT label,version FROM libraries WHERE id=?', (domain,)).fetchone()
                        if library:
                            rows = old.execute("SELECT document,title,text,'' FROM passages WHERE domain=? ORDER BY rowid",
                                               (domain,))
                            store_library(domain, *library, rows)
                    if not sync_github and old.execute("SELECT 1 FROM sqlite_master WHERE name='github_sources'").fetchone():
                        for domain, repo, sha, label, version in old.execute('''SELECT g.domain,g.repo,g.revision,l.label,l.version
                            FROM github_sources g JOIN libraries l ON l.id=g.domain ORDER BY l.rowid'''):
                            rows = ((doc, title, text, repo) for doc, title, text in old.execute(
                                'SELECT document,title,text FROM passages WHERE domain=? ORDER BY rowid', (domain,)))
                            store_library(domain, label, version, rows)
                            db.execute('INSERT INTO github_sources VALUES (?,?,?)', (domain, repo, sha))
            db.execute('INSERT INTO search(search) VALUES (\'optimize\')')
        os.replace(staged, destination)
        return report
    finally:
        Path(staged).unlink(missing_ok=True)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('archives', type=Path, help='directory containing the knowledge zip archives and optional Markdown collections')
    parser.add_argument('data', type=Path, help='local file-inbox data directory')
    parser.add_argument('--github', action='store_true', help='refresh the two pinned GitHub documentation snapshots')
    args = parser.parse_args()
    print(json.dumps(build(args.archives, args.data / 'knowledge.sqlite', args.github), ensure_ascii=False))
