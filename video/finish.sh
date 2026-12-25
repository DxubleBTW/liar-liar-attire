#!/bin/sh
# Turns the raw render into the file to upload, a small copy for a phone, and the thumbnail. sh finish.sh out/film.mp4
# The sound comes straight from public/sound/film.wav, so a new mix needs no new pictures.
# Remotion renders from JPEG pictures, so its colors are full range. Players and YouTube expect bt709 at limited range.
set -e
raw="$1"; dir="$(dirname "$raw")"
to="in_range=pc:in_color_matrix=bt601:out_range=tv:out_color_matrix=bt709:flags=accurate_rnd+full_chroma_int"
tag="format=yuv420p,setparams=range=tv:colorspace=bt709:color_primaries=bt709:color_trc=bt709"
ffmpeg -v error -y -i "$raw" -i public/sound/film.wav -filter_complex "[0:v]split=2[p][q];[p]scale=$to,$tag[a];[q]scale=1280:720:$to,$tag[b]" \
	-map "[a]" -map 1:a -c:v libx264 -preset fast -crf 14 -profile:v high -c:a aac -b:a 256k -movflags +faststart "$dir/liar-liar-attire.mp4" \
	-map "[b]" -map 1:a -c:v libx264 -preset fast -crf 22 -profile:v high -c:a aac -b:a 160k -movflags +faststart "$dir/preview.mp4"
npx remotion still Thumb "$dir/thumbnail.png" --gl=angle --log=error
ffmpeg -v error -y -i "$dir/thumbnail.png" -vf scale=1280:-1 -q:v 2 "$dir/thumbnail.jpg"
ls -l "$dir/liar-liar-attire.mp4" "$dir/preview.mp4" "$dir/thumbnail.jpg"
