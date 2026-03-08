"""
PPTX to Video API - Upload PPTX, get MP4 back.
Requires: LibreOffice, FFmpeg, PyMuPDF (pip install pymupdf lxml)
"""

import os
import sys
import tempfile
import uuid
from flask import Flask, request, send_file, jsonify
from flask_cors import CORS
from werkzeug.utils import secure_filename

# Add parent for pptx_to_video
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from pptx_to_video import (
    parse_slide_info,
    extract_audio_files,
    calculate_slide_durations,
    export_slides_via_poppler,
    build_video,
)

app = Flask(__name__)
CORS(app, origins=["http://localhost:5173", "http://localhost:5174", "http://127.0.0.1:5173", "http://127.0.0.1:5174"])
app.config["MAX_CONTENT_LENGTH"] = 200 * 1024 * 1024  # 200MB max

UPLOAD_FOLDER = tempfile.gettempdir()


def convert_pptx_to_mp4(pptx_path, output_path):
    """Run full conversion pipeline."""
    job_id = str(uuid.uuid4())[:8]
    work_dir = os.path.join(tempfile.gettempdir(), f"pptx_video_{job_id}")
    slides_dir = os.path.join(work_dir, "slides")
    audio_dir = os.path.join(work_dir, "audio")
    os.makedirs(slides_dir, exist_ok=True)
    os.makedirs(audio_dir, exist_ok=True)

    try:
        # Temporarily override work dirs in the module
        import pptx_to_video as pv
        pv.WORK_DIR = work_dir
        pv.SLIDES_DIR = slides_dir
        pv.AUDIO_DIR = audio_dir

        slides = parse_slide_info(pptx_path)
        extract_audio_files(pptx_path, audio_dir)
        slides = calculate_slide_durations(slides, audio_dir)
        success = export_slides_via_poppler(pptx_path, slides_dir)

        if not success:
            images = [f for f in os.listdir(slides_dir) if f.endswith(".png")]
            if not images:
                return False, "Could not export slide images"

        if not build_video(slides, slides_dir, audio_dir, output_path):
            return False, "Video build failed"

        return True, None
    finally:
        # Cleanup temp
        try:
            import shutil
            shutil.rmtree(work_dir, ignore_errors=True)
        except Exception:
            pass


@app.route("/health")
def health():
    return jsonify({"status": "ok", "message": "PPTX to Video API ready"})


@app.route("/convert", methods=["POST"])
def convert():
    if "file" not in request.files:
        return jsonify({"error": "No file uploaded"}), 400

    f = request.files["file"]
    if f.filename == "":
        return jsonify({"error": "No file selected"}), 400

    if not f.filename.lower().endswith(".pptx"):
        return jsonify({"error": "Only .pptx files are supported"}), 400

    try:
        safe_name = secure_filename(f.filename) or "presentation.pptx"
        pptx_path = os.path.join(UPLOAD_FOLDER, f"upload_{uuid.uuid4().hex}_{safe_name}")
        output_path = os.path.join(UPLOAD_FOLDER, f"output_{uuid.uuid4().hex}.mp4")

        f.save(pptx_path)

        success, err = convert_pptx_to_mp4(pptx_path, output_path)

        try:
            os.remove(pptx_path)
        except Exception:
            pass

        if not success:
            try:
                os.remove(output_path)
            except Exception:
                pass
            return jsonify({"error": err or "Conversion failed"}), 500

        return send_file(
            output_path,
            mimetype="video/mp4",
            as_attachment=True,
            download_name=os.path.splitext(safe_name)[0] + ".mp4",
        )
    except Exception as e:
        return jsonify({"error": str(e)}), 500


if __name__ == "__main__":
    print("PPTX to Video API - http://localhost:5000")
    print("Upload PPTX to /convert, get MP4 back")
    app.run(host="0.0.0.0", port=5000, threaded=True)
