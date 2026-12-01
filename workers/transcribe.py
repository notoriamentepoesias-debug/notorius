# Worker de transcrição do Dourado Studio (offline).
# Uso: python -I transcribe.py <midia> <pasta_modelo> <idioma|auto> <saida.json> [threads]
# Imprime uma linha JSON por segmento com progresso; grava o resultado em UTF-8.
# Não acessa rede: o modelo é carregado de uma pasta local.
import json
import os
import sys


def main():
    if len(sys.argv) < 5:
        print(json.dumps({"error": "argumentos insuficientes"}), flush=True)
        return 2
    src, model_dir, lang, out = sys.argv[1:5]
    threads = int(sys.argv[5]) if len(sys.argv) > 5 else 4
    os.environ["HF_HUB_OFFLINE"] = "1"
    from faster_whisper import WhisperModel

    model = WhisperModel(model_dir, device="cpu", compute_type="int8", cpu_threads=threads, local_files_only=True)
    segments, info = model.transcribe(
        src, language=None if lang == "auto" else lang, vad_filter=True, beam_size=1, condition_on_previous_text=False
    )
    duration = info.duration or 0
    result = []
    for s in segments:
        result.append({"start": round(s.start, 3), "end": round(s.end, 3), "text": s.text.strip()})
        print(json.dumps({"progress": min(1.0, s.end / duration) if duration else None}), flush=True)
    tmp = out + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump({"language": info.language, "duration": duration, "segments": result}, f, ensure_ascii=False)
    os.replace(tmp, out)
    print(json.dumps({"done": True, "segments": len(result)}), flush=True)
    return 0


if __name__ == "__main__":
    sys.exit(main())
