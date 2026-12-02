import subprocess
import unittest
from unittest.mock import patch

from hermes.pipeline import Pipeline
from hermes.source_discovery import INDEX_URL, JOB_TIMEOUT, discover_sources


INDEX = b'''<rss version="2.0"><channel>
<item><title>Listing</title><link>https://news.google.com/opaque</link><source url="https://known.example">Known</source></item>
<item><title>First</title><source url="https://www.publisher.example/story?id=34">Publisher</source></item>
<item><title>Duplicate</title><source url="https://publisher.example/">Duplicate</source></item>
<item><title>Second</title><source url="https://second.example/">Second</source></item>
<item><title>Third</title><source url="https://blocked.example/">Blocked</source></item>
</channel></rss>'''


class SourceDiscoveryTests(unittest.TestCase):
    def test_creates_candidates_from_distinct_robot_allowed_publishers(self):
        pages = {
            'https://www.publisher.example/': b'''<html lang="en-US"><head>
              <link rel="alternate" type="application/rss+xml" href="https://foreign.example/feed/">
              <link rel="alternate" type="application/rss+xml" href="http://[">
              <link rel="alternate" type="application/rss+xml" href="/releases.rss">
            </head></html>''',
            'https://www.publisher.example/releases.rss': b'''<rss><channel><language>kk-KZ</language>
              <item><title>Foreign story</title><link>https://foreign.example/article</link></item>
              <item><title> Local title </title><link>https://publisher.example/article</link><description>Evidence.</description></item>
            </channel></rss>''',
            'https://second.example/': b'<html><head><link rel="alternate" type="application/atom+xml" href="/atom.xml"></head></html>',
            'https://second.example/atom.xml': b'''<feed xmlns="http://www.w3.org/2005/Atom" xml:lang="ru">
              <entry><title>Atom title</title><link rel="self" href="/entry.atom"/><link href="https://second.example/story"/><summary>Some reporting.</summary></entry>
            </feed>''',
        }
        fetched = []

        def fixture_fetch(url, *, strict_public, timeout, redirects, max_bytes):
            self.assertTrue(strict_public)
            self.assertEqual(redirects, 0)
            self.assertGreater(timeout, 0)
            self.assertLessEqual(max_bytes, 1_500_000)
            fetched.append(url)
            raw = INDEX if url.startswith(INDEX_URL + '?') else pages[url]
            return raw, '', url

        with patch('hermes.source_discovery.fetch', side_effect=fixture_fetch), patch(
            'hermes.source_discovery.allowed', side_effect=lambda url, **_: 'blocked.example' not in url
        ) as robots:
            candidates = discover_sources({'cycle': 0, 'knownPublishers': ['known.example']})['candidates']
        self.assertEqual([(c['name'], c['sampleTitle'], c['locale'], c['format']) for c in candidates], [
            ('Publisher', 'Local title', 'kk', 'rss'), ('Second', 'Atom title', 'ru', 'atom'),
        ])
        self.assertEqual(sorted(fetched[1:]), sorted(pages))
        self.assertTrue(all(call.kwargs['strict_public'] and not call.kwargs['redirects'] for call in robots.call_args_list))

    def test_invalid_index_is_a_failed_job_and_empty_index_is_successful(self):
        with patch('hermes.source_discovery.fetch', return_value=(b'<html>Blocked</html>', 'text/html', INDEX_URL)):
            with self.assertRaisesRegex(ValueError, 'no RSS channel'):
                discover_sources({})
        with patch('hermes.source_discovery.fetch', return_value=(b'<rss><channel /></rss>', 'application/rss+xml', INDEX_URL)):
            self.assertEqual(discover_sources({}), {'candidates': []})
        with patch('hermes.source_discovery.fetch', side_effect=RuntimeError('Source HTTP status 429')):
            with self.assertRaisesRegex(OSError, 'temporarily unavailable'):
                discover_sources({})

    def test_publisher_failure_preserves_a_verified_candidate(self):
        def fixture_fetch(url, **_):
            if url.startswith(INDEX_URL + '?'):
                return INDEX, '', url
            if url == 'https://www.publisher.example/feed/':
                return b'<rss><channel><item><title>Missing text</title><link>/article</link></item></channel></rss>', '', url
            if url == 'https://second.example/feed/':
                return b'<rss><channel><item><title>Working</title><link>/article</link><description>Available reporting.</description></item></channel></rss>', '', url
            raise TimeoutError('Network timeout')

        with patch('hermes.source_discovery.fetch', side_effect=fixture_fetch), patch('hermes.source_discovery.allowed', return_value=True):
            result = discover_sources({'knownPublishers': ['known.example']})
        self.assertEqual([item['name'] for item in result['candidates']], ['Second'])

    def test_worker_bounds_the_discovery_process_even_if_a_network_read_stalls(self):
        with patch('hermes.source_discovery.subprocess.run', side_effect=subprocess.TimeoutExpired('worker', JOB_TIMEOUT)) as run:
            with self.assertRaisesRegex(TimeoutError, 'exceeded its time limit'):
                Pipeline(None).process({'kind': 'discover_sources', 'payload': {'cycle': 0}})
        self.assertEqual(run.call_args.kwargs['timeout'], JOB_TIMEOUT)
