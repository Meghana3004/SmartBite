"""Counts people on this machine and sends only the number to the API.

  DEVICE_KEY=... python detector.py                    # webcam
  DEVICE_KEY=... python detector.py --source hall.mp4  # recorded video
"""
import argparse
import os
import time
from collections import deque
from statistics import median

import httpx
from ultralytics import YOLO

PERSON = 0  # class id in the COCO dataset


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--source", default="0", help="camera index, video file or image")
    parser.add_argument("--api", default="http://localhost:3001")
    parser.add_argument("--every", type=float, default=5.0, help="seconds between reports")
    args = parser.parse_args()
    key = os.environ["DEVICE_KEY"]

    model = YOLO("yolov8n.pt")  # downloaded on first run
    source = int(args.source) if args.source.isdigit() else args.source
    recent: deque[int] = deque(maxlen=15)  # median smooths out one-frame misses
    last_sent = 0.0

    for result in model(source, stream=True, classes=[PERSON], conf=0.4, verbose=False, vid_stride=3):
        recent.append(len(result.boxes))
        if time.monotonic() - last_sent >= args.every:
            last_sent = time.monotonic()
            people = round(median(recent))
            try:
                httpx.post(f"{args.api}/api/occupancy", json={"people": people},
                           headers={"X-Device-Key": key}, timeout=5).raise_for_status()
                print(f"people={people}")
            except httpx.HTTPError as error:
                print(f"could not report: {error}")


if __name__ == "__main__":
    main()
