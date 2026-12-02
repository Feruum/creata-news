"""Find publishers through a public news index and validate their own feeds."""

from concurrent.futures import ThreadPoolExecutor
from html.parser import HTMLParser
from http.client import HTTPException
import json
import subprocess
import sys
from urllib.parse import urlencode, urljoin, urlsplit, urlunsplit
from xml.etree import ElementTree

from .collectors import allowed
from .extract import normalize_url, parse_feed
from .net import fetch


INDEX_URL = 'https://news.google.com/rss/search'
SEARCHES = (
    ('(AI OR robotics OR startups) Kazakhstan when:14d', 'en-US', 'US', 'en'),
    ('(стартапы OR робототехника OR "искусственный интеллект") (Казахстан OR Узбекистан) when:14d', 'ru', 'RU', 'ru'),
    ('("жасанды интеллект" OR стартап OR технология) Қазақстан when:30d', 'ru', 'RU', 'kk'),
    ('(robotics OR startups OR "climate tech") when:14d', 'en-US', 'US', 'en'),
)
LANGUAGES = {'ru', 'kk', 'en'}
MAX_PUBLISHERS = 8
MAX_FEEDS_PER_PUBLISHER = 3
PROBE_TIMEOUT = 3
JOB_TIMEOUT = 65
FEED_TYPES = {'application/rss+xml', 'application/atom+xml'}
PROBE_ERRORS = (ValueError, OSError, RuntimeError, HTTPException, ElementTree.ParseError)


class FeedLinks(HTMLParser):
    def __init__(self):
        super().__init__()
        self.urls = []
        self.language = ''

    def handle_starttag(self, tag, attrs):
        attributes = dict(attrs)
        if tag == 'html':
            self.language = attributes.get('lang') or ''
        if tag == 'link' and 'alternate' in (attributes.get('rel') or '').lower().split():
            mime = (attributes.get('type') or '').split(';', 1)[0].strip().lower()
            if mime in FEED_TYPES and attributes.get('href') and len(self.urls) < MAX_FEEDS_PER_PUBLISHER:
                self.urls.append(attributes['href'])


def _normalized_url(value):
    if not value or len(value) > 2048 or '\\' in value or any(c.isspace() or ord(c) < 32 for c in value):
        return None
    try:
        original = urlsplit(value)
        if original.username is not None or original.password is not None or not original.hostname:
            return None
        port = original.port
        if port is not None and port != (443 if original.scheme == 'https' else 80):
            return None
        return normalize_url(value)
    except (ValueError, UnicodeError):
        return None


def _publisher(url):
    return (urlsplit(url).hostname or '').rstrip('.').removeprefix('www.')


def _title(value, limit):
    return ' '.join((value or '').split())[:limit]


def _search(cycle, known):
    query, edition, country, locale = SEARCHES[cycle % len(SEARCHES)]
    params = urlencode({'q': query, 'hl': edition, 'gl': country, 'ceid': country + ':' + edition.split('-')[0]})
    try:
        raw, _, _ = fetch(f'{INDEX_URL}?{params}', strict_public=True, max_bytes=900_000, timeout=8, redirects=0)
    except RuntimeError as error:
        status = str(error).removeprefix('Source HTTP status ')
        if status.isdigit() and (status == '429' or status.startswith('5')):
            raise OSError('Public news index temporarily unavailable (HTTP ' + status + ')') from error
        raise RuntimeError('Public news index unavailable') from error
    try:
        channel = ElementTree.fromstring(raw).find('channel')
    except ElementTree.ParseError as error:
        raise ValueError('Public news index returned malformed RSS') from error
    if channel is None:
        raise ValueError('Public news index returned no RSS channel')

    publishers = []
    seen = set(known)
    for source in channel.iterfind('item/source'):
        address = _normalized_url(source.get('url'))
        if address is None:
            continue
        host = _publisher(address)
        if '.' not in host or host in seen:
            continue
        parsed = urlsplit(address)
        home = urlunsplit((parsed.scheme, parsed.netloc, '/', '', ''))
        seen.add(host)
        publishers.append((home, _title(source.text, 200) or parsed.hostname, locale))
        if len(publishers) == MAX_PUBLISHERS:
            break
    return publishers


def _read(url, max_bytes):
    if not allowed(url, strict_public=True, timeout=PROBE_TIMEOUT, redirects=0):
        raise ValueError('Publisher disallows discovery')
    return fetch(url, strict_public=True, timeout=PROBE_TIMEOUT, redirects=0, max_bytes=max_bytes)[0]


def _feed_sample(raw, feed_url, page_language, default_locale):
    feed = ElementTree.fromstring(raw)
    if feed.tag == 'rss':
        channel = feed.find('channel')
        if channel is None:
            return None
        language = channel.findtext('language')
        format_name = 'rss'
    elif feed.tag == '{http://www.w3.org/2005/Atom}feed':
        language = feed.get('{http://www.w3.org/XML/1998/namespace}lang')
        format_name = 'atom'
    else:
        return None

    declared = (language or page_language).strip().lower().replace('_', '-').split('-')[0]
    if declared and declared not in LANGUAGES:
        return None
    locale = declared or default_locale
    for item in parse_feed(raw, feed_url, locale):
        sample = _title(item['title'], 500)
        if sample and item['text'].strip() and _publisher(item['url']) == _publisher(feed_url):
            return {'format': format_name, 'sampleTitle': sample, 'locale': locale}
    return None


def _probe(publisher):
    home, name, locale = publisher
    parser = FeedLinks()
    try:
        parser.feed(_read(home, 1_200_000).decode('utf-8', errors='replace'))
    except PROBE_ERRORS:
        pass
    tried = set()
    for path in [*parser.urls, '/feed/', '/rss.xml']:
        try:
            feed_url = _normalized_url(urljoin(home, path))
        except ValueError:
            continue
        if not feed_url or _publisher(feed_url) != _publisher(home) or feed_url in tried:
            continue
        tried.add(feed_url)
        try:
            sample = _feed_sample(_read(feed_url, 1_500_000), feed_url, parser.language, locale)
            if sample:
                return {'publisherUrl': home, 'feedUrl': feed_url, 'name': name, **sample}
        except PROBE_ERRORS:
            pass
        if len(tried) == MAX_FEEDS_PER_PUBLISHER:
            break
    return None


def discover_sources(payload):
    publishers = _search(payload.get('cycle', 0), payload.get('knownPublishers') or [])
    with ThreadPoolExecutor(max_workers=4) as pool:
        candidates = [candidate for candidate in pool.map(_probe, publishers) if candidate]
    return {'candidates': candidates}


def run_source_discovery(payload):
    # Socket timeouts apply per operation. A subprocess also bounds DNS and
    # slow responses by elapsed time and frees the claim loop if they stall.
    try:
        child = subprocess.run(
            [sys.executable, '-m', 'hermes.source_discovery'],
            input=json.dumps(payload), text=True, stdout=subprocess.PIPE,
            stderr=subprocess.DEVNULL, timeout=JOB_TIMEOUT,
        )
    except subprocess.TimeoutExpired as error:
        raise TimeoutError('Source discovery exceeded its time limit') from error
    if child.returncode == 75:
        raise OSError('Public news index temporarily unavailable')
    if child.returncode != 0:
        raise ValueError('Public news index returned an unusable response')
    return json.loads(child.stdout)


if __name__ == '__main__':
    try:
        print(json.dumps(discover_sources(json.load(sys.stdin))))
    except OSError:
        sys.exit(75)
    except (ValueError, RuntimeError, HTTPException):
        sys.exit(1)
