#!/usr/bin/env python3
"""Arma los diccionarios de Tesela (tesela-dic-en.json.gz y tesela-dic-es.json.gz).

Fuentes (descargadas aparte, rutas como argumentos):
  - WordNet 3.0 (Princeton, licencia WordNet, tipo BSD): definiciones y sinónimos en inglés.
  - Multilingual Central Repository 3.0, español (Open Multilingual Wordnet 1.4, CC BY 3.0):
    palabras en español enlazadas a los sentidos de WordNet (la glosa queda en inglés).
  - OpenThesaurus-es para LibreOffice (th_es_v2.dat, LGPL 2.1): sinónimos en español.

Uso: build_dicts.py <carpeta wordnet 3.0> <wn-data-spa.tab> <th_es_v2.dat> <carpeta salida>
"""
import gzip, json, os, re, sys

POS_FILES = {'n': 'noun', 'v': 'verb', 'a': 'adj', 'r': 'adv'}
POS_NAME = {'n': 'sust.', 'v': 'verbo', 'a': 'adj.', 's': 'adj.', 'r': 'adv.'}


def read_wordnet(wn):
    synsets = {}  # (pos_file_letter, offset) -> {pos, gloss, lemmas}
    for p, name in POS_FILES.items():
        with open(os.path.join(wn, 'data.' + name), encoding='utf-8', errors='replace') as f:
            for line in f:
                if line.startswith('  '):
                    continue
                head, _, gloss = line.partition('|')
                t = head.split()
                off, ss_type, w_cnt = t[0], t[2], int(t[3], 16)
                lemmas = []
                for i in range(w_cnt):
                    w = t[4 + 2 * i]
                    w = re.sub(r'\([a-z]+\)$', '', w).replace('_', ' ')
                    if w not in lemmas:
                        lemmas.append(w)
                synsets[(p, off)] = {'pos': ss_type, 'gloss': gloss.strip(), 'lemmas': lemmas}
    order = {}  # lemma -> [(p, off)] en orden de frecuencia
    for p, name in POS_FILES.items():
        with open(os.path.join(wn, 'index.' + name), encoding='utf-8', errors='replace') as f:
            for line in f:
                if line.startswith('  '):
                    continue
                t = line.split()
                lemma = t[0].replace('_', ' ')
                p_cnt = int(t[3])
                offs = t[4 + p_cnt + 2:]
                order.setdefault(lemma, []).extend((p, o) for o in offs)
    exc = {}
    for name in ('noun', 'verb', 'adj', 'adv'):
        path = os.path.join(wn, name + '.exc')
        if os.path.exists(path):
            with open(path, encoding='utf-8', errors='replace') as f:
                for line in f:
                    t = line.split()
                    if len(t) >= 2:
                        exc.setdefault(t[0].replace('_', ' '), t[1].replace('_', ' '))
    return synsets, order, exc


def build_en(synsets, order, exc):
    keys = list(synsets.keys())
    idx = {k: i for i, k in enumerate(keys)}
    out_syn = [[POS_NAME.get(synsets[k]['pos'], ''), synsets[k]['gloss'], synsets[k]['lemmas']] for k in keys]
    words = {}
    for lemma, lst in order.items():
        words[lemma.lower()] = [idx[k] for k in lst if k in idx]
    return {
        'format': 'tesela-dic', 'version': 1, 'lang': 'en',
        'sources': ['WordNet 3.0, Princeton University (licencia WordNet)'],
        'license': 'WordNet 3.0 Copyright 2006 by Princeton University. All rights reserved. Uso, copia, modificación y distribución permitidos sin cargo, conservando este aviso. THIS SOFTWARE AND DATABASE IS PROVIDED "AS IS".',
        'synsets': out_syn, 'words': words, 'exc': exc,
    }


def build_es(synsets, mcr_path, th_path):
    spa = {}  # "offset-pos" -> [lemmas]
    with open(mcr_path, encoding='utf-8') as f:
        for line in f:
            if line.startswith('#'):
                continue
            t = line.rstrip('\n').split('\t')
            if len(t) < 3 or not t[1].endswith('lemma'):
                continue
            spa.setdefault(t[0], [])
            w = t[2].replace('_', ' ')
            if w not in spa[t[0]]:
                spa[t[0]].append(w)
    out_syn, words = [], {}
    for sid, lemmas in spa.items():
        off, pos = sid.split('-')
        key = ('a' if pos in 'as' else pos, off)
        s = synsets.get(key)
        if not s:
            continue
        i = len(out_syn)
        out_syn.append([POS_NAME.get(s['pos'], ''), s['gloss'], lemmas])
        for w in lemmas:
            words.setdefault(w.lower(), {}).setdefault('m', []).append(i)
    with open(th_path, encoding='iso-8859-1') as f:
        lines = f.read().split('\n')
    i = 1  # la primera línea es la codificación
    while i < len(lines):
        line = lines[i].strip()
        i += 1
        if not line or '|' not in line:
            continue
        word, n = line.rsplit('|', 1)
        try:
            n = int(n)
        except ValueError:
            continue
        groups = []
        for _ in range(n):
            if i >= len(lines):
                break
            parts = lines[i].strip().split('|')
            i += 1
            syns = [x for x in parts[1:] if x and x.lower() != word.lower()]
            if syns:
                groups.append(syns)
        if groups:
            words.setdefault(word.lower(), {})['t'] = groups
    return {
        'format': 'tesela-dic', 'version': 1, 'lang': 'es',
        'sources': ['OpenThesaurus-es para LibreOffice (LGPL 2.1): sinónimos',
                    'Multilingual Central Repository 3.0, vía Open Multilingual Wordnet 1.4 (CC BY 3.0): palabras en español por sentido',
                    'WordNet 3.0, Princeton University (licencia WordNet): glosa de cada sentido, en inglés'],
        'license': 'Sinónimos: OpenThesaurus-es, LGPL 2.1. Sentidos: MCR 3.0 (Gonzalez-Agirre, Laparra y Rigau, 2012), CC BY 3.0. Glosas: WordNet 3.0, Copyright 2006 Princeton University, licencia WordNet.',
        'synsets': out_syn, 'words': words,
    }


def write(obj, path):
    raw = json.dumps(obj, ensure_ascii=False, separators=(',', ':')).encode('utf-8')
    with gzip.open(path, 'wb', compresslevel=9) as f:
        f.write(raw)
    return len(raw), os.path.getsize(path)


if __name__ == '__main__':
    wn, mcr, th, out = sys.argv[1:5]
    os.makedirs(out, exist_ok=True)
    synsets, order, exc = read_wordnet(wn)
    en = build_en(synsets, order, exc)
    es = build_es(synsets, mcr, th)
    print('en', len(en['words']), 'palabras', len(en['synsets']), 'sentidos', write(en, os.path.join(out, 'tesela-dic-en.json.gz')))
    print('es', len(es['words']), 'palabras', len(es['synsets']), 'sentidos', write(es, os.path.join(out, 'tesela-dic-es.json.gz')))
