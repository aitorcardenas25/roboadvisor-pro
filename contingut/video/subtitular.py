#!/usr/bin/env python3
"""
Subtítols automàtics en català, grans i paraula a paraula, per a vídeos verticals d'Instagram.

Ús:
    python3 contingut/video/subtitular.py el-meu-video.mov
    python3 contingut/video/subtitular.py el-meu-video.mov --sortida final.mp4 --model small

Què fa:
  1. Transcriu l'àudio en català amb Whisper (s'executa a l'ordinador, gratis, sense enviar res a fora).
  2. Agrupa les paraules de 3 en 3 i crea un fitxer de subtítols amb l'estil de la marca.
  3. Retalla el vídeo a 1080×1920 (format reel) i hi grava els subtítols amb ffmpeg.
  4. Desa també el text transcrit (.txt) i els subtítols (.ass), per si vols corregir alguna paraula
     i tornar a generar el vídeo amb --subtitols fitxer.ass.

Requisits (un sol cop):  brew install ffmpeg   ·   pip3 install faster-whisper
"""
import argparse, json, subprocess, sys
from pathlib import Path

MARCA = json.loads((Path(__file__).resolve().parent.parent / "marca.json").read_text())


def hex_ass(h):  # "#RRGGBB" → "&H00BBGGRR" (format de color dels subtítols ASS)
    h = h.lstrip("#")
    return f"&H00{h[4:6]}{h[2:4]}{h[0:2]}".upper()


def transcriure(video, model_nom):
    try:
        from faster_whisper import WhisperModel
    except ImportError:
        sys.exit("Falta Whisper. Instal·la'l amb:  pip3 install faster-whisper")
    model = WhisperModel(model_nom, device="auto", compute_type="int8")
    segments, _ = model.transcribe(str(video), language="ca", word_timestamps=True, vad_filter=True)
    paraules = []
    for s in segments:
        for w in s.words or []:
            paraules.append({"text": w.word.strip(), "inici": w.start, "fi": w.end})
    return paraules


def temps(t):
    h, r = divmod(max(t, 0), 3600)
    m, s = divmod(r, 60)
    return f"{int(h)}:{int(m):02d}:{s:05.2f}"


def crear_ass(paraules, per_grup=3):
    c = MARCA["colors"]
    cap = f"""[Script Info]
ScriptType: v4.00+
PlayResX: 1080
PlayResY: 1920

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Marca,{MARCA['font']},86,{hex_ass(c['or'])},&H00FFFFFF,{hex_ass(c['fosc'])},&H64000000,-1,0,0,0,100,100,0,0,1,7,0,2,90,90,560,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
"""
    linies = []
    for i in range(0, len(paraules), per_grup):
        g = paraules[i:i + per_grup]
        fi = g[-1]["fi"]
        if i + per_grup < len(paraules):  # sense forats: fins que comença el grup següent (màx. 0,4 s)
            fi = min(paraules[i + per_grup]["inici"], fi + 0.4)
        # les paraules es tornen de color or a mesura que es diuen (efecte karaoke)
        txt = "".join(f"{{\\k{max(1, round((w['fi'] - w['inici']) * 100))}}}{w['text']} " for w in g).strip()
        linies.append(f"Dialogue: 0,{temps(g[0]['inici'])},{temps(fi)},Marca,,0,0,0,,{txt}")
    return cap + "\n".join(linies) + "\n"


def main():
    ap = argparse.ArgumentParser(description="Subtítols automàtics en català per a reels")
    ap.add_argument("video", type=Path)
    ap.add_argument("--sortida", type=Path)
    ap.add_argument("--model", default="small", help="tiny, base, small (recomanat), medium")
    ap.add_argument("--subtitols", type=Path, help="Fes servir aquest .ass (ja corregit) en lloc de transcriure")
    ap.add_argument("--paraules", type=Path, help="(proves) JSON amb [{text,inici,fi}] en lloc de transcriure")
    ap.add_argument("--per-grup", type=int, default=3, help="paraules per subtítol")
    a = ap.parse_args()

    sortida = a.sortida or a.video.with_name(a.video.stem + "-reel.mp4")
    ass = a.subtitols or a.video.with_suffix(".ass")
    if not a.subtitols:
        paraules = json.loads(a.paraules.read_text()) if a.paraules else transcriure(a.video, a.model)
        if not paraules:
            sys.exit("No s'ha detectat veu al vídeo.")
        a.video.with_suffix(".txt").write_text(" ".join(w["text"] for w in paraules) + "\n")
        ass.write_text(crear_ass(paraules, a.per_grup))
        print(f"Transcripció: {a.video.with_suffix('.txt')}  ·  Subtítols: {ass}")

    # Retalla al centre a 9:16 i escala a 1080×1920, després hi grava els subtítols
    filtre = ("crop='min(iw,ih*9/16)':'min(ih,iw*16/9)',scale=1080:1920:flags=lanczos,setsar=1,"
              f"subtitles='{ass.as_posix()}'")
    cmd = ["ffmpeg", "-y", "-loglevel", "error", "-i", str(a.video), "-vf", filtre,
           "-c:v", "libx264", "-preset", "medium", "-crf", "20", "-pix_fmt", "yuv420p",
           "-c:a", "aac", "-b:a", "160k", "-movflags", "+faststart", str(sortida)]
    subprocess.run(cmd, check=True)
    print(f"Vídeo llest: {sortida}")


if __name__ == "__main__":
    main()
