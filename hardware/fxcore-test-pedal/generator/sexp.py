"""Minimal S-expression reader/writer for KiCad files."""
import re
class Q(str):
    """Quoted string atom."""
TOK = re.compile(r'\s*(\(|\)|"(?:\\.|[^"\\])*"|[^\s()"]+)')
def parse(text):
    pos, stack, cur = 0, [], []
    for m in TOK.finditer(text):
        t = m.group(1)
        if t == '(':
            stack.append(cur); cur = []
        elif t == ')':
            done = cur; cur = stack.pop(); cur.append(done)
        elif t.startswith('"'):
            cur.append(Q(t[1:-1].replace('\\"', '"').replace('\\\\', '\\')))
        else:
            cur.append(t)
    return cur
def dump(x, ind=0):
    if isinstance(x, list):
        simple = all(not isinstance(e, list) for e in x)
        if simple:
            return '(' + ' '.join(dump(e) for e in x) + ')'
        parts = [dump(e, ind + 1) for e in x]
        return '(' + parts[0] + ''.join('\n' + '  ' * (ind + 1) + p for p in parts[1:]) + ')'
    if isinstance(x, Q):
        return '"' + x.replace('\\', '\\\\').replace('"', '\\"') + '"'
    if isinstance(x, float):
        s = f"{x:.4f}".rstrip('0').rstrip('.')
        return s if s not in ('-0', '') else '0'
    return str(x)
def find(lst, key):
    return [e for e in lst if isinstance(e, list) and e and e[0] == key]
def first(lst, key):
    r = find(lst, key); return r[0] if r else None
