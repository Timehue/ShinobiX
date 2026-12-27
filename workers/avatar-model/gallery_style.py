"""Shared paint reference for new player models. Keep paid retries on their original inputs."""
from hashlib import sha256
from pathlib import Path


GALLERY = "73214f170cdd9fb28624aa88966397d50f7e7dc455ab62a5316ac8fade0c74e3"


def reference():
    data = Path(__file__).with_name("gallery-v1.png").read_bytes()
    if sha256(data).hexdigest() != GALLERY:
        raise ValueError("gallery-style-binding")
    return data


def direction(number):
    return (f"\nImage {number} shows four unrelated characters from several angles. Use only their painted finish. "
            "For humans match the compact proportions of about four heads tall within the required pose outlines. "
            "Use softly shaded facial planes, grouped hair locks, layered fabric with deep cool folds, fine seams "
            "and narrow highlights on leather and metal. Keep the silhouette crisp and readable at 73 pixels. "
            "Preserve the player's own build, features, skin tone, colors and clothing across every angle. "
            "Never borrow a mask, hairstyle, armor, palette, pose or layout from these examples.")


def for_render(edits):
    marker = edits / "gallery-v1"
    if not marker.is_file():
        if any(edits.glob("*/submitting")):
            return False
        edits.mkdir(parents=True, exist_ok=True)
        marker.touch(exist_ok=True)
    return True
