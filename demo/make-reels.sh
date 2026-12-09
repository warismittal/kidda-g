#!/usr/bin/env bash
# Regenerates the demo reels used by `npm run seed` (needs ffmpeg). The generated files are committed.
set -e
cd "$(dirname "$0")"
mkdir -p reels
F=${FONT:-/usr/share/fonts/opentype/inter/InterDisplay-Bold.otf}
i=0
while IFS='|' read -r c0 c1 c2 title sub; do
  i=$((i+1))
  ffmpeg -nostdin -loglevel error -y -f lavfi \
    -i "gradients=s=540x960:c0=$c0:c1=$c1:c2=$c2:n=3:speed=0.015:d=7:r=30:type=radial" \
    -vf "drawtext=fontfile=$F:text='$title':fontcolor=white:fontsize=64:x=(w-text_w)/2:y=(h-text_h)/2-40+10*sin(t*2):shadowcolor=black@0.35:shadowx=2:shadowy=3,drawtext=fontfile=$F:text='$sub':fontcolor=white@0.85:fontsize=30:x=(w-text_w)/2:y=(h/2)+50" \
    -c:v libx264 -preset veryfast -crf 30 -pix_fmt yuv420p -movflags +faststart "reels/reel$i.mp4"
done <<'LIST'
0xff4f6d|0xff9a3c|0x7b2cbf|Sunset chai|golden hour in Jaipur
0x00b4a0|0x4f8bff|0x1b263b|Beach cleanup|Sunday mornings in Goa
0x7b5cff|0xff5fa2|0x240046|Open mic night|5 minutes of courage
0x2bb673|0xb6e35b|0x081c15|Triund trek|3 km to go
0xff7a45|0xffcf5a|0x9d0208|Bake with me|cardamom buns
0x5b6cff|0x5be0ff|0x03045e|Film camera|one roll, 36 shots
LIST
echo "done"
