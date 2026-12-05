#!/bin/sh
# Full-size material for the videos, from the lab's original photos and clips (which are not in the
# repository): larger copies of the photos and frames the shots are rendered over, and cuts of the clips.
#   ARAIL_ORIGINALS=/path/to/originals sh tools/video/originals.sh
# The originals are the phone's files of 9 October 2026 (PXL_20261009_<time>….jpg and .mp4). Everything
# goes to build/video/originals/ and build/video/clips/, without metadata. Without ARAIL_ORIGINALS, or
# for a file that is not there, nothing is written: the plans' `serve` then falls back to the copies in
# web/, and the clips are taken from examples/media/.
# Look at every picture made here at full size before it goes into a public video: an original shows
# more of the room than its small copy did (docs/videos.md, "Full-size material").
set -e
cd "$(dirname "$0")/../.."
src=${ARAIL_ORIGINALS:-}
mkdir -p build/video/originals build/video/clips
# the photos' longest side (px)
WIDTH=${ARAIL_PHOTO_WIDTH:-3840}

# the photos of the photo map that the videos use: <id> is the time in the original's name
for id in 132513 132542 132748 141012; do
  f=$(ls "$src"/PXL_20261009_"$id"*.jpg 2>/dev/null | head -n 1)
  [ -n "$f" ] || { echo "originals: no photo $id; the copy in web/lab-map/photos/ is used"; continue; }
  ffmpeg -v error -y -i "$f" -vf "scale='if(gt(iw,ih),$WIDTH,-2)':'if(gt(iw,ih),-2,$WIDTH)':flags=lanczos" -q:v 2 -map_metadata -1 "build/video/originals/$id.jpg"
done

# the hybrid container train's photo (web/media/ebl-container-train.jpg) is frame 727 of its clip
f="$src/PXL_20261009_141036909.mp4"
if [ -f "$f" ]; then
  ffmpeg -v error -y -i "$f" -vf "select=eq(n\,727)" -frames:v 1 -q:v 2 -map_metadata -1 build/video/originals/container-train.jpg
else echo "originals: no clip 141036909; web/media/ebl-container-train.jpg is used"; fi

# the real lab at the start: the station clip (examples/media/ebl-station-trains.mp4 is this clip from
# its first frame, every second frame, at 1920 px), at its own size, 30 frames a second
f="$src/PXL_20261009_134450852.mp4"
if [ -f "$f" ]; then
  ffmpeg -v error -y -i "$f" -t 10 -r 30 -an -c:v libx264 -crf 14 -preset fast -pix_fmt yuv420p -map_metadata -1 build/video/clips/station-trains.mp4
else
  echo "originals: no clip 134450852; examples/media/ebl-station-trains.mp4 is used"
  cp examples/media/ebl-station-trains.mp4 build/video/clips/station-trains.mp4
fi

# the real lab from the height of its trains: a regional train passing Waldhof's signals, filmed upright
# (examples/media/ebl-track-level.mp4 is this cut at 1920 px: 3.6 s from 1.6 s, a 16:9 band of the upright
# picture, which shows the table and not the wall over it)
f="$src/PXL_20261009_135355520.mp4"
if [ -f "$f" ]; then
  ffmpeg -v error -y -ss 1.6 -i "$f" -t 3.6 -r 30 -an -vf "crop=2160:1215:0:650" -c:v libx264 -crf 14 -preset fast -pix_fmt yuv420p -map_metadata -1 build/video/clips/track-level.mp4
else
  echo "originals: no clip 135355520; examples/media/ebl-track-level.mp4 is used"
  cp examples/media/ebl-track-level.mp4 build/video/clips/track-level.mp4
fi

# the curve of the turn (examples/media/ebl-curve-trains.mp4 is this clip from its first frame, every
# second frame, at 1080 px), its first 6 s at their own size, 30 frames a second
f="$src/PXL_20261009_134621398.mp4"
if [ -f "$f" ]; then
  ffmpeg -v error -y -i "$f" -t 6 -r 30 -an -c:v libx264 -crf 14 -preset fast -pix_fmt yuv420p -map_metadata -1 build/video/clips/curve-trains.mp4
else
  echo "originals: no clip 134621398; examples/media/ebl-curve-trains.mp4 is used"
  cp examples/media/ebl-curve-trains.mp4 build/video/clips/curve-trains.mp4
fi
