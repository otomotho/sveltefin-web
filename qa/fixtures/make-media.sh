#!/usr/bin/env bash
# Generate the sveltefin-web QA media library with ffmpeg only.
#
# Everything is synthesised (testsrc/gradients/sine): no copyrighted content.
# Files are short but use realistic containers, codecs and naming so Jellyfin
# scans them exactly like a real library.
#
# Usage (inside the fixtures container):
#   MEDIA_DIR=/media /fixtures/make-media.sh
#
# Requires: ffmpeg, ffprobe, perl (perl is only used to write the EPUB zip).
set -euo pipefail

MEDIA_DIR="${MEDIA_DIR:-/media}"
FFMPEG="${FFMPEG:-ffmpeg}"
FFPROBE="${FFPROBE:-ffprobe}"

log() { printf '[make-media] %s\n' "$*"; }

command -v "$FFMPEG" >/dev/null || { echo "ffmpeg not found" >&2; exit 1; }
command -v "$FFPROBE" >/dev/null || { echo "ffprobe not found" >&2; exit 1; }
command -v perl >/dev/null || { echo "perl not found (needed for EPUB)" >&2; exit 1; }

log "cleaning generated media under $MEDIA_DIR"
rm -rf \
  "$MEDIA_DIR/Movies" \
  "$MEDIA_DIR/Shows" \
  "$MEDIA_DIR/Music" \
  "$MEDIA_DIR/Books" \
  "$MEDIA_DIR/Photos"
mkdir -p \
  "$MEDIA_DIR/Movies/Aurora Drift (2026)" \
  "$MEDIA_DIR/Movies/Harbor Lights (2025)" \
  "$MEDIA_DIR/Shows/Signal Lost (2024)/Season 01" \
  "$MEDIA_DIR/Shows/Signal Lost (2024)/Season 02" \
  "$MEDIA_DIR/Music/The Lighthouse Band/Open Water" \
  "$MEDIA_DIR/Books" \
  "$MEDIA_DIR/Photos"

# ---------------------------------------------------------------------------
# Movies
# ---------------------------------------------------------------------------

# 4K HEVC Main10 HDR10, bt2020 / PQ, 30 s. MP4 keeps the colr atom readable by
# ffprobe (MKV loses color_primaries/color_transfer here). Smooth gradients
# keep the file a few MiB while exercising the 10-bit HEVC/HDR path.
log "4K HEVC HDR movie"
"$FFMPEG" -hide_banner -loglevel error -y \
  -f lavfi -i "gradients=s=3840x2160:r=24:d=30:n=4:c0=0x001020:c1=0x204060:c2=0x806040:c3=0xE0F0FF" \
  -f lavfi -i "sine=frequency=440:sample_rate=48000:duration=30" \
  -map 0:v:0 -map 1:a:0 \
  -c:v libx265 -preset ultrafast -crf 26 -pix_fmt yuv420p10le \
  -profile:v main10 -tag:v hvc1 \
  -color_primaries bt2020 -color_trc smpte2084 -colorspace bt2020nc -color_range tv \
  -x265-params "hdr-opt=1:repeat-headers=1:colorprim=bt2020:transfer=smpte2084:colormatrix=bt2020nc:master-display=G(13250,34500)B(7500,3000)R(34000,16000)WP(15635,16450)L(10000000,1):max-cll=1000,400:log-level=error" \
  -c:a aac -b:a 96k -ac 2 \
  -metadata title="Aurora Drift" \
  -metadata genre="Drama" \
  "$MEDIA_DIR/Movies/Aurora Drift (2026)/Aurora Drift (2026) - 2160p HEVC HDR.mp4"

# 1080p H.264 / AAC, 24 s, capped bitrate. This is the "watched" item.
log "1080p H.264 movie"
"$FFMPEG" -hide_banner -loglevel error -y \
  -f lavfi -i "testsrc2=s=1920x1080:r=24:d=24" \
  -f lavfi -i "sine=frequency=523.25:sample_rate=48000:duration=24" \
  -map 0:v:0 -map 1:a:0 \
  -c:v libx264 -preset veryfast -b:v 900k -maxrate 1200k -bufsize 2400k -pix_fmt yuv420p \
  -c:a aac -b:a 96k -ac 2 \
  -metadata title="Harbor Lights" \
  -metadata genre="Documentary" \
  "$MEDIA_DIR/Movies/Harbor Lights (2025)/Harbor Lights (2025) - 1080p H.264.mkv"

# Sous-titres externes de la parité (#34) : un SRT texte et un ASS stylé, tous
# deux rangés à côté du film, donc exposés par Jellyfin dans `DeliveryUrl`.
log "sous-titres externes (SRT + ASS)"
cat >"$MEDIA_DIR/Movies/Harbor Lights (2025)/Harbor Lights (2025) - 1080p H.264.fr.srt" <<'SRT'
1
00:00:01,000 --> 00:00:04,000
Bienvenue à <i>Harbor Lights</i>.

2
00:00:05,500 --> 00:00:07,250
Ligne deux\Ndeuxième ligne.

3
00:00:08,000 --> 00:00:12,000
Le port au petit matin.
SRT
cat >"$MEDIA_DIR/Movies/Harbor Lights (2025)/Harbor Lights (2025) - 1080p H.264.fr.ass" <<'ASS'
[Script Info]
Title: Harbor Lights
ScriptType: v4.00+
PlayResX: 1920
PlayResY: 1080

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Default,Arial,64,&H00FFFFFF,&H000000FF,&H00000000,&H64000000,0,0,0,0,100,100,0,0,1,3,1,2,10,10,20,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
Dialogue: 0,0:00:01.00,0:00:04.00,Default,,0,0,0,,{\an8}Bienvenue à {\i1}Harbor Lights{\i0}
Dialogue: 0,0:00:05.50,0:00:07.25,Default,,0,0,0,,Deuxième réplique\Nsur deux lignes.
Dialogue: 0,0:00:08.00,0:00:12.00,Default,,0,0,0,,Le port au petit matin.
ASS

# ---------------------------------------------------------------------------
# TV series: 2 seasons x 3 episodes, 720p H.264 / AAC, 12 s each.
# ---------------------------------------------------------------------------
make_episode() {
  local season="$1" episode="$2" title="$3" freq="$4" out
  out="$MEDIA_DIR/Shows/Signal Lost (2024)/Season 0${season}/Signal Lost S0${season}E0${episode} - ${title}.mkv"
  log "episode S0${season}E0${episode} - ${title}"
  "$FFMPEG" -hide_banner -loglevel error -y \
    -f lavfi -i "testsrc2=s=1280x720:r=24:d=12" \
    -f lavfi -i "sine=frequency=${freq}:sample_rate=48000:duration=12" \
    -map 0:v:0 -map 1:a:0 \
    -c:v libx264 -preset veryfast -b:v 450k -maxrate 600k -bufsize 1200k -pix_fmt yuv420p \
    -c:a aac -b:a 64k -ac 2 \
    -metadata title="$title" \
    -metadata show="Signal Lost" \
    -metadata season_number="$season" \
    -metadata episode_number="$episode" \
    "$out"
}

make_episode 1 1 "Static"       330
make_episode 1 2 "Carrier"      349
make_episode 1 3 "Noise Floor"  392
make_episode 2 1 "Reboot"       415
make_episode 2 2 "Handshake"    466
make_episode 2 3 "Dead Air"     494

# ---------------------------------------------------------------------------
# Music: one album, 3 FLAC tracks, 8 s each.
# ---------------------------------------------------------------------------
make_track() {
  local number="$1" title="$2" freq="$3" out
  out="$MEDIA_DIR/Music/The Lighthouse Band/Open Water/0${number} - ${title}.flac"
  log "flac track ${number} - ${title}"
  "$FFMPEG" -hide_banner -loglevel error -y \
    -f lavfi -i "sine=frequency=${freq}:sample_rate=44100:duration=8" \
    -c:a flac -compression_level 8 \
    -metadata title="$title" \
    -metadata artist="The Lighthouse Band" \
    -metadata album="Open Water" \
    -metadata album_artist="The Lighthouse Band" \
    -metadata track="${number}/3" \
    -metadata date="2025" \
    -metadata genre="Ambient" \
    "$out"
}

make_track 1 "Open Water"    220
make_track 2 "Salt and Steel" 277.18
make_track 3 "Night Watch"   329.63

# ---------------------------------------------------------------------------
# Book: a valid minimal EPUB 3 written as a stored (uncompressed) ZIP.
# perl is present in the linuxserver/ffmpeg image and its core modules are
# enough: a small CRC32 table plus pack() produce the ZIP records.
# ---------------------------------------------------------------------------
log "EPUB book"
perl - "$MEDIA_DIR/Books/The Little Server That Could.epub" <<'PERL'
use strict;
use warnings;

my $out = shift or die "usage: perl ... <out.epub>\n";

my @entries = (
    [ 'mimetype', 'application/epub+zip' ],
    [ 'META-INF/container.xml', <<'XML' ],
<?xml version="1.0" encoding="UTF-8"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles>
    <rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/>
  </rootfiles>
</container>
XML
    [ 'OEBPS/content.opf', <<'XML' ],
<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="bookid">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:identifier id="bookid">urn:uuid:6f1e2a9c-0d55-4c55-9a7b-5f0e5b2f1a01</dc:identifier>
    <dc:title>The Little Server That Could</dc:title>
    <dc:language>en</dc:language>
    <dc:creator>A. Fixture</dc:creator>
    <meta property="dcterms:modified">2026-01-01T00:00:00Z</meta>
  </metadata>
  <manifest>
    <item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>
    <item id="chapter1" href="chapter1.xhtml" media-type="application/xhtml+xml"/>
  </manifest>
  <spine>
    <itemref idref="chapter1"/>
  </spine>
</package>
XML
    [ 'OEBPS/nav.xhtml', <<'XML' ],
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="en">
<head><title>Contents</title></head>
<body>
  <nav epub:type="toc" id="toc">
    <h1>Contents</h1>
    <ol><li><a href="chapter1.xhtml">Chapter 1</a></li></ol>
  </nav>
</body>
</html>
XML
    [ 'OEBPS/chapter1.xhtml', <<'XML' ],
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xml:lang="en">
<head><title>Chapter 1</title></head>
<body>
  <h1>Chapter 1</h1>
  <p>Once upon a time a very small server decided it could stream a whole library.</p>
  <p>This file exists only to exercise the Jellyfin book reader and its API.</p>
</body>
</html>
XML
);

my @crc_table;
for my $n (0 .. 255) {
    my $c = $n;
    for (1 .. 8) {
        $c = ($c & 1) ? (0xEDB88320 ^ ($c >> 1)) : ($c >> 1);
    }
    $crc_table[$n] = $c & 0xFFFFFFFF;
}

sub crc32 {
    my ($data) = @_;
    my $c = 0xFFFFFFFF;
    for my $b (unpack('C*', $data)) {
        $c = ($crc_table[($c ^ $b) & 0xFF] ^ ($c >> 8)) & 0xFFFFFFFF;
    }
    return ($c ^ 0xFFFFFFFF) & 0xFFFFFFFF;
}

# Fixed 2026-01-01 00:00:00 in DOS format: readers only need something valid.
my $dos_time = 0;
my $dos_date = ((2026 - 1980) << 9) | (1 << 5) | 1;

my $body   = '';
my $central = '';
for my $e (@entries) {
    my ($name, $data) = @$e;
    my $len   = length($data);
    my $crc   = crc32($data);
    my $off   = length($body);
    my $flags = 0x0800; # UTF-8 names
    $body .= pack('VvvvvvVVVvv', 0x04034B50, 20, $flags, 0, $dos_time, $dos_date,
                  $crc, $len, $len, length($name), 0);
    $body .= $name;
    $body .= $data;
    $central .= pack('VvvvvvvVVVvvvvvVV', 0x02014B50, 20, 20, $flags, 0, $dos_time, $dos_date,
                     $crc, $len, $len, length($name), 0, 0, 0, 0, 0, $off);
    $central .= $name;
}

my $eocd = pack('VvvvvVVv', 0x06054B50, 0, 0, scalar(@entries), scalar(@entries),
                length($central), length($body), 0);

open(my $fh, '>:raw', $out) or die "cannot write $out: $!";
print {$fh} $body, $central, $eocd;
close($fh) or die "close $out: $!";
PERL

# ---------------------------------------------------------------------------
# Photo: 1920x1280 JPEG (home videos / photos library).
# ---------------------------------------------------------------------------
log "photo"
"$FFMPEG" -hide_banner -loglevel error -y \
  -f lavfi -i "gradients=s=1920x1280:r=1:d=1:n=3:c0=0x0B1D33:c1=0xE07A3F:c2=0xFFF2D0" \
  -frames:v 1 -q:v 2 \
  "$MEDIA_DIR/Photos/Harbor Sunset.jpg"

# ---------------------------------------------------------------------------
# Report what was produced.
# ---------------------------------------------------------------------------
log "generated files:"
find "$MEDIA_DIR" -type f -printf '%10s  %p\n' | sort -k2
log "total: $(find "$MEDIA_DIR" -type f -printf '%s\n' | awk '{s+=$1} END {printf "%.1f MiB", s/1048576}')"

# Fail loudly if the 4K file is not actually 10-bit HEVC HDR.
probe="$("$FFPROBE" -v error -select_streams v:0 \
  -show_entries stream=codec_name,pix_fmt,color_transfer,color_primaries \
  -of default=noprint_wrappers=1 \
  "$MEDIA_DIR/Movies/Aurora Drift (2026)/Aurora Drift (2026) - 2160p HEVC HDR.mp4")"
printf '%s\n' "$probe" | grep -q 'codec_name=hevc' || { echo "4K fixture is not HEVC" >&2; exit 1; }
printf '%s\n' "$probe" | grep -q 'pix_fmt=yuv420p10le' || { echo "4K fixture is not 10-bit" >&2; exit 1; }
printf '%s\n' "$probe" | grep -q 'color_transfer=smpte2084' || { echo "4K fixture is not HDR10" >&2; exit 1; }
printf '%s\n' "$probe" | grep -q 'color_primaries=bt2020' || { echo "4K fixture is not bt2020" >&2; exit 1; }
log "4K fixture verified: $probe"
