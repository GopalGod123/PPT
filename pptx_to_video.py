"""
Automated PPTX-to-MP4 converter.

Preserves slide content, narration audio, and timing.
Uses LibreOffice for slide rendering and FFmpeg for video assembly.
"""

import zipfile
import subprocess
import tempfile
import os
import sys
import json
import shutil
import re
from lxml import etree

PPTX_PATH = r"D:\soumyasn\SEO Optimization Guide_ On-Page & Off-Page Strategies.pptx new.pptx"
OUTPUT_PATH = r"D:\soumyasn\SEO Optimization Guide.mp4"

SOFFICE = r"C:\Program Files\LibreOffice\program\soffice.exe"
FFMPEG = "ffmpeg"
FFPROBE = "ffprobe"

WORK_DIR = os.path.join(tempfile.gettempdir(), "pptx_video_export")
SLIDES_DIR = os.path.join(WORK_DIR, "slides")
AUDIO_DIR = os.path.join(WORK_DIR, "audio")

FPS = 30
VIDEO_WIDTH = 1920
VIDEO_HEIGHT = 1080
DEFAULT_SLIDE_DURATION = 5.0
TRANSITION_DURATION = 1.0
AUDIO_GAP = 0.5  # small gap between sequential audio clips

NS = {
    "p": "http://schemas.openxmlformats.org/presentationml/2006/main",
    "a": "http://schemas.openxmlformats.org/drawingml/2006/main",
    "r": "http://schemas.openxmlformats.org/officeDocument/2006/relationships",
    "p14": "http://schemas.microsoft.com/office/powerpoint/2010/main",
    "pkg": "http://schemas.openxmlformats.org/package/2006/relationships",
}


def get_audio_duration(filepath):
    result = subprocess.run(
        [FFPROBE, "-v", "quiet", "-show_entries", "format=duration", "-of", "json", filepath],
        capture_output=True, text=True,
    )
    data = json.loads(result.stdout)
    return float(data["format"]["duration"])


def extract_audio_files(pptx_path, output_dir):
    """Extract all audio/media MP3 files from the PPTX."""
    os.makedirs(output_dir, exist_ok=True)
    with zipfile.ZipFile(pptx_path, "r") as z:
        for name in z.namelist():
            if name.startswith("ppt/media/media") and name.endswith(".mp3"):
                basename = os.path.basename(name)
                out_path = os.path.join(output_dir, basename)
                with open(out_path, "wb") as f:
                    f.write(z.read(name))
    print(f"  Extracted audio files to {output_dir}")


def parse_slide_info(pptx_path):
    """Parse each slide for transition timing, audio mapping, and durations."""
    slides = []

    with zipfile.ZipFile(pptx_path, "r") as z:
        pres_xml = z.read("ppt/presentation.xml")
        pres_root = etree.fromstring(pres_xml)
        slide_id_list = pres_root.findall(".//p:sldIdLst/p:sldId", NS)
        slide_count = len(slide_id_list)
        print(f"  Found {slide_count} slides")

        for i in range(1, slide_count + 1):
            slide_path = f"ppt/slides/slide{i}.xml"
            rels_path = f"ppt/slides/_rels/slide{i}.xml.rels"

            slide_xml = z.read(slide_path)
            root = etree.fromstring(slide_xml)

            # --- Transition info ---
            adv_time_ms = None
            trans_dur_ms = 2000
            trans_elems = root.findall(".//p:transition", NS)
            for t in trans_elems:
                if "advTm" in t.attrib:
                    adv_time_ms = int(t.attrib["advTm"])
                dur_val = t.attrib.get(f"{{{NS['p14']}}}dur")
                if dur_val:
                    trans_dur_ms = int(dur_val)

            # --- Audio file mapping ---
            # Build relationship map: rId -> target file
            rel_map = {}
            if rels_path in z.namelist():
                rels_xml = z.read(rels_path)
                rels_root = etree.fromstring(rels_xml)
                for rel in rels_root:
                    rid = rel.attrib.get("Id", "")
                    target = rel.attrib.get("Target", "")
                    rel_type = rel.attrib.get("Type", "")
                    rel_map[rid] = {"target": target, "type": rel_type}

            # Build shape spid -> audio filename mapping from <p:audio> elements
            spid_to_audio = {}
            audio_elements = root.findall(".//p:audio", NS)
            for aud in audio_elements:
                media_node = aud.find("p:cMediaNode", NS)
                if media_node is not None:
                    tgt = media_node.find(".//p:spTgt", NS)
                    if tgt is not None:
                        spid = tgt.attrib.get("spid")
                        if spid and spid not in spid_to_audio:
                            spid_to_audio[spid] = None

            # Match shapes to their audio files via slide XML shape tree
            sp_elements = root.findall(".//{%s}sp" % NS["p"])
            for sp in sp_elements:
                nvSpPr = sp.find("{%s}nvSpPr" % NS["p"])
                if nvSpPr is None:
                    continue
                cNvPr = nvSpPr.find("{%s}cNvPr" % NS["p"])
                if cNvPr is None:
                    continue
                sp_id = cNvPr.attrib.get("id")
                if sp_id in spid_to_audio:
                    # Look for hyperlink/action with audio reference
                    for elem in sp.iter():
                        for attr_name, attr_val in elem.attrib.items():
                            if attr_name.endswith("}id") or attr_name == "id":
                                continue
                            if attr_val in rel_map:
                                target = rel_map[attr_val]["target"]
                                if ".mp3" in target:
                                    fname = os.path.basename(target)
                                    spid_to_audio[sp_id] = fname

            # Also try matching via nvPr/audioFile or similar
            pic_elements = root.findall(".//{%s}pic" % NS["p"])
            for pic in pic_elements:
                nvPicPr = pic.find("{%s}nvPicPr" % NS["p"])
                if nvPicPr is None:
                    continue
                cNvPr = nvPicPr.find("{%s}cNvPr" % NS["p"])
                if cNvPr is None:
                    continue
                sp_id = cNvPr.attrib.get("id")
                if sp_id in spid_to_audio:
                    nvPr = nvPicPr.find("{%s}nvPr" % NS["p"])
                    if nvPr is not None:
                        audio_file = nvPr.find("{%s}audioFile" % NS["a"])
                        if audio_file is not None:
                            link = audio_file.attrib.get(f"{{{NS['r']}}}link")
                            if link and link in rel_map:
                                fname = os.path.basename(rel_map[link]["target"])
                                spid_to_audio[sp_id] = fname

            # --- Extract mediacall sequence from timing ---
            mediacall_sequence = []
            timing = root.find(".//p:timing", NS)
            if timing is not None:
                for ctn in timing.iter(f"{{{NS['p']}}}cTn"):
                    preset_class = ctn.attrib.get("presetClass")
                    if preset_class == "mediacall":
                        dur = ctn.attrib.get("dur")
                        dur_ms = int(dur) if dur and dur != "indefinite" else None

                        cmd_elem = ctn.find(f".//{{{NS['p']}}}cmd")
                        if cmd_elem is not None:
                            bhvr = cmd_elem.find(f"{{{NS['p']}}}cBhvr", NS)
                            if bhvr is not None:
                                inner_ctn = bhvr.find(f"{{{NS['p']}}}cTn", NS)
                                if inner_ctn is not None:
                                    d = inner_ctn.attrib.get("dur")
                                    if d and d != "indefinite":
                                        dur_ms = int(d)

                                tgt_el = bhvr.find(f".//{{{NS['p']}}}spTgt", NS)
                                if tgt_el is not None:
                                    target_spid = tgt_el.attrib.get("spid")
                                    audio_file = spid_to_audio.get(target_spid)
                                    mediacall_sequence.append({
                                        "spid": target_spid,
                                        "dur_ms": dur_ms,
                                        "audio_file": audio_file,
                                    })

            # Deduplicate mediacall entries (same spid appears multiple times)
            seen_spids = set()
            unique_mediacalls = []
            for mc in mediacall_sequence:
                if mc["spid"] not in seen_spids:
                    seen_spids.add(mc["spid"])
                    unique_mediacalls.append(mc)

            # --- Collect audio files for this slide from relationships ---
            slide_audio_files = []
            for rid, info in rel_map.items():
                if "audio" in info["type"] and ".mp3" in info["target"]:
                    fname = os.path.basename(info["target"])
                    if fname not in slide_audio_files:
                        slide_audio_files.append(fname)
            slide_audio_files.sort(key=lambda x: int(re.search(r"(\d+)", x).group()))

            slides.append({
                "index": i,
                "adv_time_ms": adv_time_ms,
                "trans_dur_ms": trans_dur_ms,
                "audio_files": slide_audio_files,
                "mediacalls": unique_mediacalls,
            })

    return slides


def export_slides_as_images(pptx_path, output_dir):
    """Use LibreOffice to export each slide as a PNG image."""
    os.makedirs(output_dir, exist_ok=True)

    # First convert to PDF (LibreOffice handles this well)
    pdf_dir = os.path.join(WORK_DIR, "pdf_temp")
    os.makedirs(pdf_dir, exist_ok=True)

    print("  Converting PPTX to PDF via LibreOffice...")
    subprocess.run(
        [SOFFICE, "--headless", "--convert-to", "pdf", "--outdir", pdf_dir, pptx_path],
        capture_output=True, text=True, timeout=120,
    )

    pdf_files = [f for f in os.listdir(pdf_dir) if f.endswith(".pdf")]
    if not pdf_files:
        print("  ERROR: LibreOffice PDF export failed. Trying direct PNG export...")
        subprocess.run(
            [SOFFICE, "--headless", "--convert-to", "png", "--outdir", output_dir, pptx_path],
            capture_output=True, text=True, timeout=120,
        )
        return

    pdf_path = os.path.join(pdf_dir, pdf_files[0])

    # Use FFmpeg to convert PDF pages to PNG images
    # First get page count
    print("  Extracting slide images from PDF...")
    
    # Use poppler/pdftoppm if available, otherwise use FFmpeg
    # Actually, let's use Python Pillow with pdf2image or just use FFmpeg
    # FFmpeg can handle PDFs: ffmpeg -i input.pdf output_%d.png
    result = subprocess.run(
        [FFMPEG, "-i", pdf_path, "-vf", f"scale={VIDEO_WIDTH}:{VIDEO_HEIGHT}", 
         os.path.join(output_dir, "slide_%03d.png")],
        capture_output=True, text=True, timeout=120,
    )

    if result.returncode != 0:
        print(f"  FFmpeg PDF conversion output: {result.stderr[:500]}")
        # Fallback: use LibreOffice to export directly to images
        print("  Trying alternative: Impress image export...")
        try_impress_export(pptx_path, output_dir)
    else:
        print(f"  Slide images exported to {output_dir}")


def try_impress_export(pptx_path, output_dir):
    """Use LibreOffice UNO API to export slides as images."""
    export_script = os.path.join(WORK_DIR, "export_slides.py")
    
    script_content = f'''
import subprocess
import os

pptx = r"{pptx_path}"
outdir = r"{output_dir}"
soffice = r"{SOFFICE}"

# Convert to individual images using LibreOffice filter
# First to ODP, then export slides
subprocess.run([soffice, "--headless", "--convert-to", "odp", "--outdir", outdir, pptx],
               capture_output=True, timeout=120)

# Try converting ODP to PNG
odp_files = [f for f in os.listdir(outdir) if f.endswith(".odp")]
if odp_files:
    odp_path = os.path.join(outdir, odp_files[0])
    os.remove(odp_path)

# Try HTML export which gives individual slide images  
subprocess.run([soffice, "--headless", "--convert-to", "html", "--outdir", outdir, pptx],
               capture_output=True, timeout=120)
'''
    with open(export_script, "w") as f:
        f.write(script_content)
    subprocess.run([sys.executable, export_script], capture_output=True, timeout=120)


def export_slides_via_poppler(pptx_path, output_dir):
    """Alternative: convert via PDF using Python libraries."""
    os.makedirs(output_dir, exist_ok=True)
    
    pdf_dir = os.path.join(WORK_DIR, "pdf_temp")
    os.makedirs(pdf_dir, exist_ok=True)
    
    print("  Converting PPTX to PDF via LibreOffice...")
    result = subprocess.run(
        [SOFFICE, "--headless", "--convert-to", "pdf", "--outdir", pdf_dir, pptx_path],
        capture_output=True, text=True, timeout=120,
    )
    print(f"  LibreOffice stdout: {result.stdout.strip()}")
    if result.stderr.strip():
        print(f"  LibreOffice stderr: {result.stderr.strip()}")
    
    pdf_files = [f for f in os.listdir(pdf_dir) if f.endswith(".pdf")]
    if not pdf_files:
        print("  ERROR: No PDF generated!")
        return False
    
    pdf_path = os.path.join(pdf_dir, pdf_files[0])
    print(f"  PDF generated: {pdf_path}")
    
    # Try using Pillow with fitz (PyMuPDF) to convert PDF pages to images
    try:
        import fitz  # PyMuPDF
        doc = fitz.open(pdf_path)
        page_count = len(doc)
        for page_num in range(page_count):
            page = doc[page_num]
            mat = fitz.Matrix(VIDEO_WIDTH / page.rect.width, VIDEO_HEIGHT / page.rect.height)
            pix = page.get_pixmap(matrix=mat)
            img_path = os.path.join(output_dir, f"slide_{page_num + 1:03d}.png")
            pix.save(img_path)
        doc.close()
        print(f"  Exported {page_count} slide images via PyMuPDF")
        return True
    except ImportError:
        pass
    
    # Fallback: use pdftoppm if available
    try:
        result = subprocess.run(
            ["pdftoppm", "-png", "-r", "300", "-scale-to-x", str(VIDEO_WIDTH), 
             "-scale-to-y", str(VIDEO_HEIGHT), pdf_path, os.path.join(output_dir, "slide")],
            capture_output=True, text=True, timeout=120,
        )
        if result.returncode == 0:
            # Rename files to match expected pattern
            for f in sorted(os.listdir(output_dir)):
                if f.startswith("slide-") and f.endswith(".png"):
                    num = int(f.replace("slide-", "").replace(".png", ""))
                    new_name = f"slide_{num:03d}.png"
                    os.rename(os.path.join(output_dir, f), os.path.join(output_dir, new_name))
            return True
    except FileNotFoundError:
        pass
    
    # Last fallback: use Pillow directly (limited PDF support)
    try:
        from PIL import Image
        # Pillow can open PDFs if Ghostscript is installed
        img = Image.open(pdf_path)
        page_num = 0
        while True:
            try:
                img.seek(page_num)
                frame = img.copy().convert("RGB")
                frame = frame.resize((VIDEO_WIDTH, VIDEO_HEIGHT), Image.LANCZOS)
                img_path = os.path.join(output_dir, f"slide_{page_num + 1:03d}.png")
                frame.save(img_path)
                page_num += 1
            except EOFError:
                break
        print(f"  Exported {page_num} slide images via Pillow")
        return True
    except Exception as e:
        print(f"  Pillow PDF failed: {e}")
    
    return False


def calculate_slide_durations(slides, audio_dir):
    """Calculate the actual duration for each slide based on audio and timing data."""
    for slide in slides:
        audio_files = slide["audio_files"]
        
        if slide["adv_time_ms"] is not None:
            slide["duration"] = slide["adv_time_ms"] / 1000.0
        elif audio_files:
            total_audio = 0
            for af in audio_files:
                af_path = os.path.join(audio_dir, af)
                if os.path.exists(af_path):
                    total_audio += get_audio_duration(af_path)
            slide["duration"] = total_audio + AUDIO_GAP * len(audio_files)
        else:
            slide["duration"] = DEFAULT_SLIDE_DURATION

        # Calculate audio start times within the slide
        audio_timeline = []
        offset = AUDIO_GAP
        for af in audio_files:
            af_path = os.path.join(audio_dir, af)
            if os.path.exists(af_path):
                dur = get_audio_duration(af_path)
                audio_timeline.append({"file": af, "start": offset, "duration": dur})
                offset += dur + AUDIO_GAP
        slide["audio_timeline"] = audio_timeline

    return slides


def build_video(slides, slides_dir, audio_dir, output_path):
    """Use FFmpeg to assemble the final video from slide images and audio."""
    
    # Step 1: Create a slideshow video from images (no audio yet)
    print("  Building slideshow video track...")
    
    slide_images = sorted([f for f in os.listdir(slides_dir) if f.endswith(".png")])
    if not slide_images:
        print("  ERROR: No slide images found!")
        return False
    
    print(f"  Found {len(slide_images)} slide images")
    
    # Create a concat file for FFmpeg with precise durations
    concat_file = os.path.join(WORK_DIR, "slides_concat.txt")
    with open(concat_file, "w") as f:
        for idx, slide in enumerate(slides):
            if idx < len(slide_images):
                img_path = os.path.join(slides_dir, slide_images[idx])
                duration = slide["duration"]
                f.write(f"file '{img_path}'\n")
                f.write(f"duration {duration:.3f}\n")
        # Repeat last image to avoid FFmpeg concat demuxer issue
        if slide_images:
            f.write(f"file '{os.path.join(slides_dir, slide_images[-1])}'\n")
    
    # Create the video track from images
    video_only = os.path.join(WORK_DIR, "video_only.mp4")
    
    cmd = [
        FFMPEG, "-y",
        "-f", "concat", "-safe", "0",
        "-i", concat_file,
        "-vf", f"scale={VIDEO_WIDTH}:{VIDEO_HEIGHT}:force_original_aspect_ratio=decrease,pad={VIDEO_WIDTH}:{VIDEO_HEIGHT}:(ow-iw)/2:(oh-ih)/2:black,fps={FPS}",
        "-c:v", "libx264", "-preset", "medium", "-crf", "18",
        "-pix_fmt", "yuv420p",
        video_only,
    ]
    
    print(f"  Running FFmpeg video generation...")
    result = subprocess.run(cmd, capture_output=True, text=True, timeout=600)
    if result.returncode != 0:
        print(f"  FFmpeg video error: {result.stderr[-1000:]}")
        return False
    
    print(f"  Video track created: {video_only}")
    
    # Step 2: Build a single audio track with all narration at correct timestamps
    print("  Building audio track...")
    
    # Calculate global audio timeline
    global_audio_events = []
    cumulative_time = 0.0
    
    for slide in slides:
        for at in slide.get("audio_timeline", []):
            global_start = cumulative_time + at["start"]
            af_path = os.path.join(audio_dir, at["file"])
            if os.path.exists(af_path):
                global_audio_events.append({
                    "file": af_path,
                    "start": global_start,
                    "duration": at["duration"],
                })
        cumulative_time += slide["duration"]
    
    total_video_duration = cumulative_time
    print(f"  Total video duration: {total_video_duration:.1f}s ({total_video_duration/60:.1f} min)")
    print(f"  Audio events: {len(global_audio_events)}")
    
    if not global_audio_events:
        print("  No audio to add, video track is the final output.")
        shutil.copy2(video_only, output_path)
        return True
    
    # Build FFmpeg complex filter for audio mixing
    audio_merged = os.path.join(WORK_DIR, "audio_merged.wav")
    
    # Use adelay filter to position each audio clip at the right time
    input_args = []
    filter_parts = []
    
    for idx, evt in enumerate(global_audio_events):
        input_args.extend(["-i", evt["file"]])
        delay_ms = int(evt["start"] * 1000)
        filter_parts.append(f"[{idx}:a]adelay={delay_ms}|{delay_ms}[a{idx}]")
    
    # Mix all audio streams together
    mix_inputs = "".join(f"[a{i}]" for i in range(len(global_audio_events)))
    filter_parts.append(f"{mix_inputs}amix=inputs={len(global_audio_events)}:duration=longest:normalize=0[aout]")
    
    filter_complex = ";".join(filter_parts)
    
    # Generate merged audio
    cmd = [FFMPEG, "-y"]
    cmd.extend(input_args)
    cmd.extend([
        "-filter_complex", filter_complex,
        "-map", "[aout]",
        "-c:a", "pcm_s16le",
        "-ar", "44100",
        audio_merged,
    ])
    
    print("  Merging audio tracks (this may take a moment)...")
    result = subprocess.run(cmd, capture_output=True, text=True, timeout=600)
    if result.returncode != 0:
        print(f"  FFmpeg audio merge error: {result.stderr[-1000:]}")
        # Try a simpler approach: concatenate audio sequentially
        return build_video_simple_audio(slides, video_only, audio_dir, output_path)
    
    print(f"  Audio track created: {audio_merged}")
    
    # Step 3: Combine video and audio
    print("  Combining video and audio tracks...")
    cmd = [
        FFMPEG, "-y",
        "-i", video_only,
        "-i", audio_merged,
        "-c:v", "copy",
        "-c:a", "aac", "-b:a", "192k",
        "-shortest",
        output_path,
    ]
    
    result = subprocess.run(cmd, capture_output=True, text=True, timeout=300)
    if result.returncode != 0:
        print(f"  FFmpeg combine error: {result.stderr[-500:]}")
        return False
    
    return True


def build_video_simple_audio(slides, video_only, audio_dir, output_path):
    """Fallback: concatenate all audio files sequentially and merge with video."""
    print("  Using simplified audio assembly (fallback)...")
    
    # Collect all audio files in order
    all_audio = []
    for slide in slides:
        for af in slide.get("audio_files", []):
            af_path = os.path.join(audio_dir, af)
            if os.path.exists(af_path):
                all_audio.append(af_path)
    
    if not all_audio:
        shutil.copy2(video_only, output_path)
        return True
    
    # Create concat list for audio
    audio_concat = os.path.join(WORK_DIR, "audio_concat.txt")
    with open(audio_concat, "w") as f:
        for af in all_audio:
            f.write(f"file '{af}'\n")
    
    # Concatenate audio
    audio_merged = os.path.join(WORK_DIR, "audio_simple.aac")
    cmd = [
        FFMPEG, "-y",
        "-f", "concat", "-safe", "0",
        "-i", audio_concat,
        "-c:a", "aac", "-b:a", "192k",
        audio_merged,
    ]
    result = subprocess.run(cmd, capture_output=True, text=True, timeout=300)
    if result.returncode != 0:
        print(f"  Audio concat error: {result.stderr[-500:]}")
        shutil.copy2(video_only, output_path)
        return True
    
    # Combine
    cmd = [
        FFMPEG, "-y",
        "-i", video_only,
        "-i", audio_merged,
        "-c:v", "copy", "-c:a", "copy",
        "-shortest",
        output_path,
    ]
    result = subprocess.run(cmd, capture_output=True, text=True, timeout=300)
    if result.returncode != 0:
        print(f"  Combine error: {result.stderr[-500:]}")
        return False
    
    return True


def main():
    print("=" * 60)
    print("  PPTX to MP4 Video Converter")
    print("=" * 60)
    print()
    
    os.makedirs(WORK_DIR, exist_ok=True)
    os.makedirs(SLIDES_DIR, exist_ok=True)
    os.makedirs(AUDIO_DIR, exist_ok=True)
    
    # Step 1: Parse slide info
    print("[1/5] Parsing presentation structure...")
    slides = parse_slide_info(PPTX_PATH)
    for s in slides:
        audio_str = ", ".join(s["audio_files"]) if s["audio_files"] else "none"
        adv = f"{s['adv_time_ms']/1000:.1f}s" if s["adv_time_ms"] else "auto"
        print(f"  Slide {s['index']:2d}: advTm={adv:>8s}, audio=[{audio_str}]")
    
    # Step 2: Extract audio
    print("\n[2/5] Extracting audio narration...")
    extract_audio_files(PPTX_PATH, AUDIO_DIR)
    
    # Step 3: Calculate durations
    print("\n[3/5] Calculating slide durations...")
    slides = calculate_slide_durations(slides, AUDIO_DIR)
    total_dur = sum(s["duration"] for s in slides)
    for s in slides:
        print(f"  Slide {s['index']:2d}: {s['duration']:>7.1f}s")
    print(f"  Total duration: {total_dur:.1f}s ({total_dur/60:.1f} min)")
    
    # Step 4: Export slides as images
    print("\n[4/5] Exporting slide images...")
    existing_images = sorted([f for f in os.listdir(SLIDES_DIR) if f.endswith(".png")])
    if len(existing_images) >= len(slides):
        print(f"  Reusing {len(existing_images)} existing slide images")
    else:
        success = export_slides_via_poppler(PPTX_PATH, SLIDES_DIR)
        if not success:
            images_check = [f for f in os.listdir(SLIDES_DIR) if f.endswith(".png")]
            if not images_check:
                print("  Trying direct LibreOffice image export...")
                export_slides_as_images(PPTX_PATH, SLIDES_DIR)
    
    images = sorted([f for f in os.listdir(SLIDES_DIR) if f.endswith(".png")])
    print(f"  Slide images available: {len(images)}")
    
    if not images:
        print("\n  ERROR: Could not generate slide images. Aborting.")
        sys.exit(1)
    
    # Step 5: Build video
    print(f"\n[5/5] Building final video...")
    success = build_video(slides, SLIDES_DIR, AUDIO_DIR, OUTPUT_PATH)
    
    if success and os.path.exists(OUTPUT_PATH):
        size_mb = os.path.getsize(OUTPUT_PATH) / (1024 * 1024)
        print(f"\n{'=' * 60}")
        print(f"  SUCCESS! Video saved to:")
        print(f"  {OUTPUT_PATH}")
        print(f"  Size: {size_mb:.1f} MB")
        print(f"  Duration: ~{total_dur/60:.1f} minutes")
        print(f"{'=' * 60}")
    else:
        print("\n  ERROR: Video generation failed.")
        sys.exit(1)


if __name__ == "__main__":
    main()
