from __future__ import annotations
import json, os, sys
from pathlib import Path
import typst

CACHE = os.environ.get('RETAINPDF_TYPST_PACKAGE_CACHE') or str(Path(__file__).resolve().parent / 'typst-package-cache')
Path(CACHE).mkdir(parents=True, exist_ok=True)

def parse_common(args):
    font_paths=[]; root=None; rest=[]; i=0
    while i < len(args):
        a=args[i]
        if a == '--font-path' and i+1 < len(args):
            font_paths.append(args[i+1]); i+=2
        elif a == '--root' and i+1 < len(args):
            root=args[i+1]; i+=2
        elif a == '--ignore-system-fonts':
            i+=1
        else:
            rest.append(a); i+=1
    return font_paths, root, rest

def main(argv):
    if not argv or argv[0] in ('--version','-V'):
        print('typst 0.15.2 (dsh-RetainPDF PyPI binding shim)'); return 0
    cmd, args = argv[0], argv[1:]
    if cmd == 'compile':
        fmt=None; ppi=None; rest=[]; i=0; font_paths=[]; root=None
        while i < len(args):
            a=args[i]
            if a == '--font-path' and i+1 < len(args): font_paths.append(args[i+1]); i+=2
            elif a == '--root' and i+1 < len(args): root=args[i+1]; i+=2
            elif a == '--format' and i+1 < len(args): fmt=args[i+1]; i+=2
            elif a == '--ppi' and i+1 < len(args): ppi=int(args[i+1]); i+=2
            elif a == '--ignore-system-fonts': i+=1
            else: rest.append(a); i+=1
        if len(rest) < 1:
            print('typst shim: compile needs input [output]', file=sys.stderr); return 2
        inp=rest[0]; out=rest[1] if len(rest)>1 else None
        kwargs={'output': out, 'root': root, 'font_paths': font_paths, 'package_cache_path': CACHE}
        if fmt: kwargs['format']=fmt
        if ppi: kwargs['ppi']=ppi
        typst.compile(inp, **kwargs)
        return 0
    if cmd == 'eval':
        inp=None; rest=[]; i=0; font_paths=[]; root=None
        while i < len(args):
            a=args[i]
            if a == '--in' and i+1 < len(args): inp=args[i+1]; i+=2
            elif a == '--root' and i+1 < len(args): root=args[i+1]; i+=2
            elif a == '--font-path' and i+1 < len(args): font_paths.append(args[i+1]); i+=2
            elif a == '--format' and i+1 < len(args): i+=2
            else: rest.append(a); i+=1
        if not inp or not rest:
            print('typst shim: eval needs --in file expression', file=sys.stderr); return 2
        out=typst.eval(input=inp, expression=rest[0], format='json', root=root, font_paths=font_paths, package_cache_path=CACHE)
        print(out); return 0
    if cmd == 'query':
        inp=None; selector=None; field=None; rest=[]; i=0; font_paths=[]; root=None
        while i < len(args):
            a=args[i]
            if a == '--root' and i+1 < len(args): root=args[i+1]; i+=2
            elif a == '--font-path' and i+1 < len(args): font_paths.append(args[i+1]); i+=2
            elif a == '--field' and i+1 < len(args): field=args[i+1]; i+=2
            elif a == '--format' and i+1 < len(args): i+=2
            else: rest.append(a); i+=1
        if len(rest)>=2: inp=rest[0]; selector=rest[1]
        elif len(rest)==1: selector=rest[0]
        if not inp or not selector:
            print('typst shim: query needs input selector', file=sys.stderr); return 2
        out=typst.query(input=inp, selector=selector, field=field, format='json', root=root, font_paths=font_paths, package_cache_path=CACHE)
        print(out); return 0
    print(f'typst shim: unsupported command {cmd}', file=sys.stderr); return 2
if __name__ == '__main__':
    try:
        raise SystemExit(main(sys.argv[1:]))
    except Exception as exc:
        print(f'error: {type(exc).__name__}: {exc}', file=sys.stderr)
        raise SystemExit(1)

