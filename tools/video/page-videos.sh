#!/bin/sh
# Rebuilds the project page's videos from the lab's clips, photos and pages (about two hours):
#   [ARAIL_ORIGINALS=/path/to/originals] sh tools/video/page-videos.sh
# Needs Node with the dev dependencies (npm install), the Python tools with OpenCV
# (pip install -e "tools[headless]") and ffmpeg. Frames, poses and clips go to build/video/.
set -e
cd "$(dirname "$0")/../.."
render() { node tools/video/render.mjs "tools/video/plans/$1.json"; }

# first, every shot of both videos within the frames its plan renders: a shot too long fails here, not
# after an hour of rendering
for p in hero terminal-card; do arail-compose "tools/video/plans/$p.json" --check; done

# full-size material where the lab's originals are at hand (ARAIL_ORIGINALS, see originals.sh): larger
# copies of the photos, the clips of the real lab cut at their own size; without them, the copies of
# web/ and examples/media/
sh tools/video/originals.sh
# the station and the container train at 1280 px, for the plans that hold a frame of them (station*.json,
# terminal-wagons*.json: not in the page's video; the browser of the render loads a whole clip as one file)
ffmpeg -v error -y -i examples/media/ebl-station-trains.mp4 -t 6 -vf scale=1280:720 -an -c:v libx264 -crf 14 -preset fast build/video/clips/station-trains-720.mp4
ffmpeg -v error -y -ss 5 -i examples/media/ebl-station-trains.mp4 -t 5 -vf scale=1280:720 -an -c:v libx264 -crf 14 -preset fast build/video/clips/station-trains-720b.mp4
ffmpeg -v error -y -i examples/media/ebl-terminal-wagons.mp4 -vf scale=1280:720 -an -c:v libx264 -crf 14 -preset fast build/video/clips/terminal-wagons-720.mp4

# the town at the curve: raw poses, the stabilized poses, then the frames with them
render town-pass1
arail-stabilize build/video/town-raw.json -o build/video/town-poses.json --motion build/video/town-motion.json \
  --ref=-2000,-300,-500,600 --plane=-2400,-60,6000,640 --plane=-2400,-560,-450,-60 --plane=-2500,640,-100,1480
render town-pass2
# the phone over the table: the photos of the photo map and the container train's photo in ARail, the
# town's photo at night, the frame beside the truck
for p in photos/132513 photos/132542 photos/132748 photos/141012 terminal-photo terminal-truck night-town; do render $p; done
# the flyover from above, then from the ground (the drawn table, at the eye height of its people)
for p in above-curve above-trees above-ways above-terminal above-station above-night platform-people trams-buses bikes city-wide; do render $p; done
for p in ground-houses ground-cars ground-ways ground-crane ground-platform ground-trams ground-bikes ground-night ground-morning ground-end ground-square; do render $p; done
# pages of the site, recorded as they are used: the game's title, the big game's missions, the builder
for f in tools/video/plans/screens/*.json; do node tools/video/screen.mjs "$f"; done
# the story (its lines typed into the terminal box), then the terminal card's video
sh tools/video/story.sh tools/video/plans/hero.json
arail-compose tools/video/plans/terminal-card.json
# each shot of the project page's video on its own, without lines or sound, to combine them again:
#   arail-compose tools/video/plans/hero.json --shots <dir>
