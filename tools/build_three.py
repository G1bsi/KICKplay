"""Збирає public/vendor/three-r187.js — three.js і потрібні додатки одним звичайним скриптом (window.THREE),
як колись three.min.js r128. Сторінки підключають його синхронно, тож код режимів працює без змін порядку завантаження.

    python tools/build_three.py            # завантажить вихідники з jsDelivr (версія VERSION)
    python tools/build_three.py <тека>     # або візьме вже завантажені файли з теки

ES-модулі перетворюються в замикання: `import {a, b as c} from 'x'` → `const {a, b: c} = <модуль x>`,
`export {a, b as c}` → `return {a, c: b}`. В кінець дописується tools/three-compat.js (сумісність із кодом під r128).
"""
import os, re, sys, urllib.request

VERSION = '0.187.0'
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'public', 'vendor', 'three-r187.js')
CDN = 'https://cdn.jsdelivr.net/npm/three@' + VERSION + '/'
# (ім'я модуля, шлях у пакеті) — у порядку залежностей
CORE = [('core', 'build/three.core.js'), ('module', 'build/three.module.js')]
ADDONS = [
    ('CopyShader', 'examples/jsm/shaders/CopyShader.js'),
    ('LuminosityHighPassShader', 'examples/jsm/shaders/LuminosityHighPassShader.js'),
    ('Pass', 'examples/jsm/postprocessing/Pass.js'),
    ('MaskPass', 'examples/jsm/postprocessing/MaskPass.js'),
    ('ShaderPass', 'examples/jsm/postprocessing/ShaderPass.js'),
    ('RenderPass', 'examples/jsm/postprocessing/RenderPass.js'),
    ('EffectComposer', 'examples/jsm/postprocessing/EffectComposer.js'),
    ('UnrealBloomPass', 'examples/jsm/postprocessing/UnrealBloomPass.js'),
    ('BufferGeometryUtils', 'examples/jsm/utils/BufferGeometryUtils.js'),
    ('SkeletonUtils', 'examples/jsm/utils/SkeletonUtils.js'),
    ('GLTFLoader', 'examples/jsm/loaders/GLTFLoader.js'),
    ('OrbitControls', 'examples/jsm/controls/OrbitControls.js'),
    ('Reflector', 'examples/jsm/objects/Reflector.js'),
]
# модулі, що лишаються простором імен (THREE.SkeletonUtils.clone), а не розкладаються в THREE
NAMESPACES = {'SkeletonUtils', 'BufferGeometryUtils'}

IMPORT_RE = re.compile(r"^import\s*\{([^}]*)\}\s*from\s*'([^']+)';[ \t]*\n", re.M)
EXPORT_RE = re.compile(r"^export\s*\{([^}]*)\}\s*(?:from\s*'([^']+)')?\s*;[ \t]*\n?", re.M)


def names(block):
    """'a, b as c' → [('a', 'a'), ('b', 'c')]"""
    out = []
    for part in block.split(','):
        part = part.strip()
        if not part:
            continue
        m = re.fullmatch(r'(\w+)(?:\s+as\s+(\w+))?', part)
        assert m, part
        out.append((m.group(1), m.group(2) or m.group(1)))
    return out


def read(src_dir, rel):
    if src_dir:
        p = os.path.join(src_dir, os.path.basename(rel))
        with open(p, encoding='utf-8') as f:
            return f.read()
    with urllib.request.urlopen(CDN + rel) as r:
        return r.read().decode('utf-8')


def module_var(spec, here):
    """адреса з import → змінна модуля в бандлі"""
    if spec == 'three':
        return '__THREE'
    if spec == './three.core.js':
        return '__m_core'
    base = os.path.splitext(os.path.basename(spec))[0]
    assert base in dict(ADDONS), (here, spec)
    return '__m_' + base


def convert(name, code):
    """ES-модуль → (код замикання, список експортів [(локальне, зовнішнє, з_модуля)])"""
    head, exports = [], []
    for m in IMPORT_RE.finditer(code):
        src = module_var(m.group(2), name)
        head.append('const { ' + ', '.join(a if a == b else a + ': ' + b for a, b in names(m.group(1))) + ' } = ' + src + ';')
    body = IMPORT_RE.sub('', code)
    for m in EXPORT_RE.finditer(body):
        src = module_var(m.group(2), name) if m.group(2) else None
        for a, b in names(m.group(1)):
            exports.append((a, b, src))
    body = EXPORT_RE.sub('', body)
    assert not re.search(r'^\s*(import|export)\b', body, re.M), name + ': лишились import/export'
    assert 'import.meta' not in body and 'import(' not in body, name
    ret = ', '.join(b + ': ' + a for a, b, src in exports if src is None)
    # коментарі цілими рядками — геть (JSDoc у three займає більше за код). Безпечно: у JS це коментарі,
    # а всередині шаблонних рядків із GLSL — теж коментарі, лише GLSL-ні
    body = re.sub(r'^[ \t]*/\*\*(?:(?!\*/).)*\*/[ \t]*\n', '', body, flags=re.M | re.S)   # блок до ПЕРШОГО */, і лише якщо після нього кінець рядка
    body = re.sub(r'^[ \t]*//[^\n]*\n', '', body, flags=re.M)
    body = re.sub(r'\n{3,}', '\n\n', body)
    js = ('const __m_' + name + ' = (function () {\n\'use strict\';\n' + '\n'.join(head) + '\n' + body +
          '\nreturn { ' + ret + ' };\n})();\n')
    return js, exports


def main():
    src_dir = sys.argv[1] if len(sys.argv) > 1 else None
    parts = ['/* three.js r' + VERSION.split('.')[1] + ' (MIT, © three.js authors) — зібрано tools/build_three.py для KICKplay:\n'
             '   ядро + GLTFLoader, SkeletonUtils, OrbitControls, EffectComposer/RenderPass/ShaderPass/UnrealBloomPass, Reflector\n'
             '   одним скриптом (window.THREE) + шар сумісності з кодом під r128 (tools/three-compat.js). Не редагувати вручну. */\n'
             '(function () {\n']
    # ядро: three.core.js + three.module.js; публічне API = те, що експортує three.module.js
    core_js, core_exp = convert('core', read(src_dir, CORE[0][1]))
    mod_js, mod_exp = convert('module', read(src_dir, CORE[1][1]))
    parts += [core_js, mod_js]
    api = []
    for a, b, src in mod_exp:
        api.append(b + ': ' + ('__m_core.' + a if src == '__m_core' else '__m_module.' + b))
    parts.append('const __THREE = { ' + ', '.join(api) + ' };\n')
    # додатки
    extra = []
    for name, rel in ADDONS:
        js, exp = convert(name, read(src_dir, rel))
        parts.append(js)
        if name in NAMESPACES:
            extra.append(name + ': __m_' + name)
        else:
            extra += [b + ': __m_' + name + '.' + b for a, b, src in exp]
    parts.append('window.THREE = Object.assign(__THREE, { ' + ', '.join(extra) + ' });\n})();\n')
    with open(os.path.join(ROOT, 'tools', 'three-compat.js'), encoding='utf-8') as f:
        parts.append(f.read())
    out = ''.join(parts)
    with open(OUT, 'w', encoding='utf-8', newline='\n') as f:
        f.write(out)
    print('OK', OUT, len(out), 'байт; API', len(api), 'назв + додатки', len(extra))


if __name__ == '__main__':
    main()
