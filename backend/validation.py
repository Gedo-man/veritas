"""Request validation and response normalization."""

import re
from backend.providers import ADAPTERS, ProviderError

SECRET = re.compile(r'-----BEGIN [A-Z ]*PRIVATE KEY-----|\b(?:sk-[A-Za-z0-9_-]{12,}|AIza[A-Za-z0-9_-]{20,}|AKIA[A-Z0-9]{16})\b|\b(?:password|api[_ -]?key|access[_ -]?token)\s*[:=]\s*\S+|\b\d{3}-\d{2}-\d{4}\b',re.I)


def bounded(value, limit):
    if not isinstance(value,str) or len(value)>limit:
        raise ValueError('Invalid or oversized text.')
    if SECRET.search(value):
        raise ValueError('Possible secret detected; remove it before sending.')
    return value


def exact(obj, keys):
    if not isinstance(obj,dict) or set(obj)!=set(keys):
        raise ValueError('Unexpected payload fields.')
    return obj


def turn(t):
    exact(t,('question','answer'));bounded(t['question'],2000);bounded(t['answer'],3500)


def validate_summary(data):
    """A request to fold one turn that left the raw window into the running summary."""
    exact(data,('message','provider','summary','turn','source'))
    if data['provider'] not in ADAPTERS:
        raise ValueError('Unknown provider.')
    bounded(data['summary'],4000); turn(data['turn']); bounded(data['source'],8000)
    return data


SOURCE_PART_LIMIT = 60000   # one native message stays well under 256 KB


def validate_source_summary(data):
    """A request to summarize one part of a captured source (or the summaries of its parts)."""
    exact(data,('message','provider','title','text','previous'))
    if data['provider'] not in ADAPTERS:
        raise ValueError('Unknown provider.')
    bounded(data['title'],300); bounded(data['previous'],8000)
    if not bounded(data['text'],SOURCE_PART_LIMIT).strip():
        raise ValueError('Source text required.')
    return data


def validate(data):
    if 'web_search' in data:   # optional: Google Search for this answer (Gemini only)
        exact(data,('provider','context','web_search'))
        if not isinstance(data['web_search'],bool): raise ValueError('Invalid web search flag.')
    else: exact(data,('provider','context'))
    if not isinstance(data['provider'],str) or data['provider'] not in ADAPTERS:
        raise ValueError('Unknown provider.')
    c=data['context']
    fields=('question','anchor','nearby','source_summary','summary','history','memory')
    if isinstance(c,dict) and 'answer_style' in c:
        exact(c,(*fields,'answer_style'))
        if c['answer_style']!='brief': raise ValueError('Invalid answer style.')
    else: exact(c,fields)
    if not bounded(c['question'],2000).strip():
        raise ValueError('Question required.')
    def block(b,limit):
        exact(b,('kind','text')); bounded(b['kind'],30); bounded(b['text'],limit)
    if c['anchor'] is not None: block(c['anchor'],4000)
    for name,limit in [('nearby',2),('history',4)]:
        if not isinstance(c[name],list) or len(c[name])>limit: raise ValueError('Context exceeds limit.')
    for b in c['nearby']: block(b,2000)
    bounded(c['source_summary'],8000); bounded(c['summary'],4000)
    for t in c['history']:
        turn(t)
    if c['memory'] != {}:
        raise ValueError('Learning memory is disabled.')
    return data


def normalize(result):
    # Validate the answer without extracting learning memory.
    if not isinstance(result, dict):
        raise ProviderError('Invalid provider response.')

    answer = result.get('answer')

    if not isinstance(answer, str) or not answer.strip():
        raise ProviderError('Missing answer in provider response.')

    return {'answer': answer[:15000], 'memory': []}


