"""Load KiCad library symbols, flatten 'extends', list pins per unit."""
import copy, functools, re
from sexp import parse, find, first, Q
LIBDIR = '/usr/share/kicad/symbols'
@functools.lru_cache(None)
def load_lib(lib, path=None):
    root = parse(open(path or f'{LIBDIR}/{lib}.kicad_sym').read())[0]
    return {s[1]: s for s in find(root, 'symbol')}
def get_symbol(lib, name, path=None):
    """Return a flattened symbol definition named 'lib:name'."""
    syms = load_lib(lib, path)
    s = copy.deepcopy(syms[name])
    ext = first(s, 'extends')
    if ext:
        parent = get_symbol(lib, ext[1], path)
        # child's properties override parent's
        props = {p[1]: p for p in find(s, 'property')}
        body = []
        for e in parent[2:]:
            if isinstance(e, list) and e[0] == 'property' and e[1] in props:
                body.append(props.pop(e[1]))
            elif isinstance(e, list) and e[0] == 'symbol':
                e = copy.deepcopy(e); e[1] = Q(e[1].replace(parent[1].split(':')[-1] + '_', name + '_', 1)); body.append(e)
            else:
                body.append(e)
        body += list(props.values())
        s = ['symbol', Q(name)] + body
    s[1] = Q(f'{lib}:{name}')
    return s
def pins(sym, unit):
    """List of dicts: number, name, type, x, y, ang for one unit (style 1)."""
    out = []
    base = sym[1].split(':')[-1]
    for sub in find(sym, 'symbol'):
        m = re.match(re.escape(base) + r'_(\d+)_(\d+)$', sub[1])
        if not m: continue
        u, st = int(m.group(1)), int(m.group(2))
        if u not in (0, unit) or st not in (0, 1): continue
        for p in find(sub, 'pin'):
            at = first(p, 'at')
            out.append(dict(type=p[1], name=first(p, 'name')[1], number=first(p, 'number')[1],
                            x=float(at[1]), y=float(at[2]), ang=float(at[3]) if len(at) > 3 else 0.0,
                            hidden='hide' in p))
    return out
def units(sym):
    base = sym[1].split(':')[-1]; us = set()
    for sub in find(sym, 'symbol'):
        m = re.match(re.escape(base) + r'_(\d+)_(\d+)$', sub[1])
        if m and int(m.group(1)) > 0: us.add(int(m.group(1)))
    return sorted(us) or [1]
