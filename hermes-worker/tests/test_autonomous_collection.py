import os
import threading
import unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

from hermes.accounting import reconcile_outbox, save_record
from hermes.collectors import collect
from hermes.extract import extract_html


class AutonomousCollectionTests(unittest.TestCase):
    def test_corrupt_receipt_does_not_block_other_receipts(self):
        class AccountingAPI:
            committed = []

            def post(self, path, usage):
                self.committed.append((path, usage['reservationId']))

        with TemporaryDirectory() as directory, patch.dict(os.environ, {'CREATA_WORKER_STATE_DIR': directory}):
            broken = Path(directory) / '000-broken.json'
            broken.write_text('{"incomplete":', encoding='utf-8')
            save_record({'jobId': 'healthy', 'phase': 'draft', 'usage': {'reservationId': 'paid'}, 'checkpointed': True})
            api = AccountingAPI()
            with self.assertLogs('hermes.accounting', level='WARNING'):
                cursor = reconcile_outbox(api, limit=1)
            self.assertEqual(cursor, broken.name)
            self.assertEqual(api.committed, [])
            reconcile_outbox(api, after=cursor, limit=1)
            self.assertEqual(api.committed, [('/internal/ai/commit', 'paid')])
            self.assertEqual(list(Path(directory).glob('*.json')), [broken])

    def test_article_page_identity_distinguishes_headline_from_dated_teasers(self):
        article = '<main><h1>Newsroom</h1><article><header><h1>Story</h1></header><p>Report.</p><a href="/related">Related</a></article></main>'
        listing = '<main><h1>News</h1><article><h2>Teaser</h2><meta itemprop="datePublished" content="2026-12-01"><time datetime="2026-12-01">Yesterday</time></article></main>'
        story = extract_html(article, 'https://example.org/story')
        self.assertTrue(story['articlePage'])
        self.assertEqual(story['title'], 'Story')
        self.assertFalse(extract_html(listing, 'https://example.org/news')['articlePage'])

    def test_website_keeps_primary_story_alongside_related_article_elements(self):
        url = 'https://example.org/story'
        related_url = 'https://example.org/related'
        primary = (
            '<main><h1>Newsroom</h1><article><header><h1>Primary story</h1></header>'
            f'<time datetime="2026-12-03">3 December</time><p>{"Primary reporting. " * 20}</p></article>'
            '<section><h2>More news</h2><article><meta property="article:published_time" content="2026-12-01">'
            '<h2><a href="/related">Related story</a></h2></article></section></main>'
        )
        related = f'<article><h1>Related story</h1><p>{"Related reporting. " * 20}</p></article>'
        for metadata, date in (
            ('', '2026-12-03'),
            ('<meta name="pubdate" content="2026-12-02">', '2026-12-02'),
        ):
            with self.subTest(date=date):
                pages = {url: metadata + primary, related_url: related}
                with patch('hermes.collectors.page', side_effect=lambda target: extract_html(pages[target], target)):
                    items = collect({'type': 'website', 'url': url})['items']
                self.assertEqual([item['title'] for item in items], ['Primary story', 'Related story'])
                self.assertEqual(items[0]['publishedAt'], date + 'T00:00:00Z')
                self.assertNotIn('Related story', items[0]['text'])

    def test_website_prioritizes_news_over_navigation_and_keeps_explicit_single_page(self):
        requested = []

        class Fixture(BaseHTTPRequestHandler):
            def log_message(self, *_):
                pass

            def do_GET(self):
                requested.append(self.path)
                if self.path == '/robots.txt':
                    content = 'User-agent: *\nAllow: /'
                elif self.path == '/news':
                    nav = ''.join(f'<a href="/nav/{n}">Menu {n}</a>' for n in range(25))
                    content = f'<nav>{nav}</nav><main><h1>News</h1><p>{"Listing intro. " * 20}</p><a href="/story">Latest story</a></main>'
                elif self.path == '/story':
                    content = f'<article><h1>Actual news</h1><p>{"Reported evidence. " * 25}</p></article>'
                else:
                    content = '<h1>Navigation page</h1>'
                self.send_response(200)
                self.send_header('Content-Type', 'text/html')
                self.end_headers()
                self.wfile.write(content.encode())

        with ThreadingHTTPServer(('127.0.0.1', 0), Fixture) as server:
            thread = threading.Thread(target=server.serve_forever, daemon=True)
            thread.start()
            try:
                url = f'http://127.0.0.1:{server.server_port}/news'
                with patch.dict(os.environ, {'CREATA_ENV': 'test', 'CREATA_ALLOW_PRIVATE_SOURCES': '1'}):
                    result = collect({'type': 'website', 'url': url})
                    single = collect({'type': 'website', 'url': url, 'singlePage': True})
                self.assertEqual([item['title'] for item in result['items']], ['Actual news'])
                self.assertEqual([item['url'] for item in single['items']], [url])
                self.assertFalse(any(path.startswith('/nav/') for path in requested))
            finally:
                server.shutdown()
                thread.join()
