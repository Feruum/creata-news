import re
from dataclasses import dataclass, field
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime
from html import unescape
from html.parser import HTMLParser
from urllib.parse import urlsplit, urlunsplit, parse_qsl, urlencode, urljoin
import xml.etree.ElementTree as ET

def normalize_url(url):
    p=urlsplit(url.strip())
    if p.scheme not in ('http','https') or not p.hostname or p.username or p.password: raise ValueError('Invalid source URL')
    host=p.hostname.lower().encode('idna').decode()
    if ':' in host: host='['+host+']'
    if p.port and p.port != (443 if p.scheme=='https' else 80): host+=':'+str(p.port)
    query=sorted((k,v) for k,v in parse_qsl(p.query,keep_blank_values=True) if not k.lower().startswith('utm_') and k.lower() not in ('fbclid','gclid'))
    return urlunsplit((p.scheme.lower(),host,p.path or '/',urlencode(query),''))

@dataclass
class ArticleSection:
    heading: list[str] = field(default_factory=list)
    parts: list[str] = field(default_factory=list)
    metadata: dict[str, str] = field(default_factory=dict)
    inline_date: str | None = None


class ArticleParser(HTMLParser):
    ignored={'script','style','nav','footer','header','aside','noscript','svg','form','button'}
    article_ignored=ignored - {'header'}
    breaks={'p','div','section','h1','h2','h3','li','br','blockquote','article','main'}
    void={'br','img','meta','link','hr','input','source','wbr','area','base','embed','param','track','col'}
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.stack=[];self.parts=[];self.article=[];self.title=[];self.heading=[];self.links=[];self.content_links=[];self.description='';self.metadata={}
        self.sections: list[ArticleSection] = []
        self.current_article: ArticleSection | None = None
        self.inline_date = None

    def handle_starttag(self,tag,attrs):
        attrs=dict(attrs)
        in_article = 'article' in self.stack
        ignored = self.article_ignored if in_article else self.ignored
        in_navigation = any(parent in ignored for parent in self.stack)
        section = self.current_article if self.stack.count('article') == 1 else None
        if tag == 'article' and not in_article and not in_navigation:
            self.current_article = ArticleSection()
            self.sections.append(self.current_article)
        if tag == 'a' and attrs.get('href') and not in_navigation:
            links = self.content_links if in_article or 'main' in self.stack else self.links
            links.append(attrs['href'])
        if tag == 'meta' and not in_navigation:
            key = (attrs.get('name') or attrs.get('property') or attrs.get('itemprop') or '').lower()
            if key:
                value = attrs.get('content', '')
                if not any(parent in self.stack for parent in ('main', 'article', 'section')):
                    self.metadata[key] = value
                    if key == 'description':
                        self.description = value
                elif section is not None:
                    section.metadata.setdefault(key, value)
        if tag == 'time' and not in_navigation and attrs.get('datetime'):
            if section is not None and section.inline_date is None:
                section.inline_date = attrs['datetime']
            elif not in_article and self.inline_date is None:
                self.inline_date = attrs['datetime']
        if tag not in self.void:self.stack.append(tag)
        if tag in self.breaks:self._append('\n')
    def handle_endtag(self,tag):
        if tag in self.breaks:self._append('\n')
        if tag in self.stack:
            pos=len(self.stack)-1-self.stack[::-1].index(tag)
            del self.stack[pos:]
            if 'article' not in self.stack:
                self.current_article = None
    def _append(self,text):
        ignored = self.article_ignored if 'article' in self.stack else self.ignored
        if any(t in ignored for t in self.stack):return
        if 'title' in self.stack:self.title.append(text);return
        self.parts.append(text)
        if 'article' in self.stack or 'main' in self.stack:self.article.append(text)
        section = self.current_article if self.stack.count('article') == 1 else None
        if section is not None:
            section.parts.append(text)
        if 'h1' in self.stack:
            self.heading.append(text)
            if section is not None:
                section.heading.append(text)
    def handle_data(self,data):self._append(data)

def clean_text(value):
    return '\n\n'.join(re.sub(r'\s+',' ',part).strip() for part in re.split(r'\n+',value) if part.strip()).strip()

def extract_html(html,url):
    parser=ArticleParser();parser.feed(html)
    titled_sections = [section for section in parser.sections if clean_text(''.join(section.heading))]
    primary = titled_sections[0] if len(titled_sections) == 1 else None
    section = primary or (parser.sections[0] if len(parser.sections) == 1 else None)
    page_date = publication_date(parser.metadata)
    article_page = parser.metadata.get('og:type', '').lower() == 'article' or bool(page_date) or primary is not None
    parts = section.parts if article_page and section is not None else parser.article or parser.parts
    text=clean_text(''.join(parts))
    heading = primary.heading if primary is not None else parser.heading
    title=clean_text(''.join(heading or parser.title))
    links=[]
    for href in parser.content_links + parser.links:
        try:
            target=normalize_url(urljoin(url,href))
            if urlsplit(target).netloc==urlsplit(normalize_url(url)).netloc and target not in links:links.append(target)
        except ValueError:continue
    result={'title':title[:500], 'text':text[:100000], 'links':links[:100], 'url':normalize_url(url), 'description':parser.description}
    result['articlePage'] = article_page
    metadata = section.metadata if article_page and section is not None else {}
    date = page_date or publication_date(metadata)
    if not date and article_page:
        date = parse_date(section.inline_date if section is not None else parser.inline_date)
    if date:
        result['publishedAt'] = date
    author = parser.metadata.get('author') or parser.metadata.get('article:author') or metadata.get('author') or metadata.get('article:author')
    if author:result['author']=author[:500]
    return result

def publication_date(metadata):
    return parse_date(metadata.get('article:published_time') or metadata.get('datepublished') or metadata.get('pubdate'))


def parse_date(value):
    if not value:return None
    try:
        try:d=datetime.fromisoformat(value.replace('Z','+00:00'))
        except ValueError:d=parsedate_to_datetime(value)
        if d.tzinfo is None:d=d.replace(tzinfo=timezone.utc)
        return d.astimezone(timezone.utc).isoformat().replace('+00:00','Z')
    except (ValueError,TypeError,OverflowError):return None

def parse_feed(data,url,locale):
    if len(data)>5_000_000:raise ValueError('Feed too large')
    root=ET.fromstring(data)
    def local(tag):return tag.rsplit('}',1)[-1]
    out=[]
    for entry in root.iter():
        if local(entry.tag) not in ('item','entry'):continue
        fields={};link=''
        for child in entry:
            name=local(child.tag)
            value=''.join(child.itertext()).strip()
            if name=='link' and child.attrib.get('rel','alternate')=='alternate':link=child.attrib.get('href',value)
            fields[name]=value
        link=link or fields.get('link','')
        if not link:continue
        raw=fields.get('encoded') or fields.get('content') or fields.get('description') or fields.get('summary','')
        try:
            extracted=extract_html(raw,urljoin(url,link))
            item={'url':normalize_url(urljoin(url,link)),'title':unescape(fields.get('title',''))[:500],'text':extracted['text'],'locale':locale}
        except ValueError:continue
        date=parse_date(fields.get('pubDate') or fields.get('published') or fields.get('updated'))
        if date:item['publishedAt']=date
        if fields.get('author') or fields.get('creator'):item['author']=fields.get('author') or fields.get('creator')
        out.append(item)
        if len(out)>=100:break
    return out
