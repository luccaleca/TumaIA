#!/usr/bin/env python3
"""Baixa posts de imagem de um perfil público (sem login) via instaloader.

Uso: python instagram-instaloader.py <username> <outdir> [max_posts]
Saída: arquivos .jpg/.png em outdir e meta.json com legendas.
Exit 0 = ok; 2 = erro amigável (bloqueio/perfil); 1 = uso inválido.
"""
from __future__ import annotations

import json
import sys
import traceback
from pathlib import Path


def main() -> int:
    if len(sys.argv) < 3:
        print("Uso: instagram-instaloader.py <username> <outdir> [max_posts]", file=sys.stderr)
        return 1

    username = sys.argv[1].strip().lstrip("@").lower()
    outdir = Path(sys.argv[2])
    max_posts = int(sys.argv[3]) if len(sys.argv) > 3 else 30

    if not username:
        print(json.dumps({"ok": False, "error": "username_vazio"}))
        return 2

    try:
        import instaloader
    except ImportError:
        print(
            json.dumps(
                {
                    "ok": False,
                    "error": "instaloader_ausente",
                    "message": "Instale instaloader (pip install instaloader) para importar perfis públicos.",
                }
            )
        )
        return 2

    outdir.mkdir(parents=True, exist_ok=True)
    for old in outdir.glob("*"):
        if old.is_file() and old.name != ".gitkeep":
            try:
                old.unlink()
            except OSError:
                pass

    L = instaloader.Instaloader(
        dirname_pattern=str(outdir),
        filename_pattern="{date_utc}_UTC_{shortcode}",
        download_videos=False,
        download_video_thumbnails=False,
        download_geotags=False,
        download_comments=False,
        save_metadata=False,
        compress_json=False,
        post_metadata_txt_pattern="",
        max_connection_attempts=2,
        quiet=True,
    )

    posts_meta = []
    try:
        profile = instaloader.Profile.from_username(L.context, username)
        count = 0
        for post in profile.get_posts():
            if count >= max_posts:
                break
            if post.is_video:
                continue
            try:
                L.download_post(post, target=outdir.name)
            except Exception as e:  # noqa: BLE001
                print(f"post_skip:{post.shortcode}:{e}", file=sys.stderr)
                continue
            # instaloader pode gravar em cwd/target — normaliza para outdir
            count += 1
            posts_meta.append(
                {
                    "shortcode": post.shortcode,
                    "caption": post.caption or "",
                    "date": post.date_utc.isoformat() if post.date_utc else None,
                }
            )
    except Exception as e:  # noqa: BLE001
        msg = str(e) or "falha_instagram"
        print(
            json.dumps(
                {
                    "ok": False,
                    "error": "instagram_bloqueou",
                    "message": (
                        "Não foi possível ler o perfil no Instagram agora "
                        "(bloqueio, perfil privado ou rede). Use o cache local da demo."
                    ),
                    "detail": msg[:300],
                }
            )
        )
        traceback.print_exc(file=sys.stderr)
        return 2

    # Move arquivos gerados em subpastas para outdir
    for path in list(outdir.rglob("*")):
        if not path.is_file():
            continue
        if path.suffix.lower() not in {".jpg", ".jpeg", ".png", ".webp"}:
            if path.name != "meta.json":
                try:
                    path.unlink()
                except OSError:
                    pass
            continue
        dest = outdir / path.name
        if path.resolve() != dest.resolve():
            try:
                path.replace(dest)
            except OSError:
                pass

    images = sorted(
        [
            p.name
            for p in outdir.iterdir()
            if p.is_file() and p.suffix.lower() in {".jpg", ".jpeg", ".png", ".webp"}
        ]
    )
    meta = {"ok": True, "username": username, "images": images, "posts": posts_meta}
    (outdir / "meta.json").write_text(json.dumps(meta, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps(meta, ensure_ascii=False))
    return 0 if images else 2


if __name__ == "__main__":
    raise SystemExit(main())
