# Listas de frecuencia para el revisor (palabras poco frecuentes).
# Fuente: FrequencyWords de Hermit Dave (OpenSubtitles 2018), contenido CC BY-SA 4.0.
# Uso: python3 -I tools/build_freq.py <es_50k.txt> <en_50k.txt> dic
import gzip, re, sys, os
out = sys.argv[3]
for lang, path in (('es', sys.argv[1]), ('en', sys.argv[2])):
    words, seen = [], set()
    for line in open(path, encoding='utf-8'):
        w = line.split(' ')[0].strip().lower()
        if not re.fullmatch(r"[^\W\d_]+(?:['’-][^\W\d_]+)*", w) or w in seen: continue
        seen.add(w); words.append(w)
    data = '\n'.join(words).encode('utf-8')
    with gzip.open(os.path.join(out, 'tesela-freq-%s.txt.gz' % lang), 'wb', 9) as f: f.write(data)
    print(lang, len(words), len(data), os.path.getsize(os.path.join(out, 'tesela-freq-%s.txt.gz' % lang)))
