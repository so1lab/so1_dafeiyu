"""Local-only hand inference. No video frames or landmarks cross stdout."""
import hashlib
import json
import math
import os
import sys
import tempfile
import threading
import time
from pathlib import Path


def send(**event):
    print(json.dumps(event, separators=(',', ':')), flush=True)


def geometry(points, width, height):
    def d(i, j):
        return math.hypot((points[i].x-points[j].x)*width,
                          (points[i].y-points[j].y)*height)
    span = (d(5, 17) + d(0, 9)) * .5
    if span < min(width, height)*.065 or d(5,17) < span*.42:
        return dict(state="none")
    def straight(t):
        return (d(t,0)>1.20*d(t-2,0) and d(t,t-2)>.30*span and
                d(t,t-3)>.91*(d(t,t-2)+d(t-2,t-3)))
    def folded(t):
        return d(t,0)<1.12*d(t-2,0)
    extended=sum(straight(t) for t in (8,12,16,20))
    def center(axis, ids):
        return sum(getattr(points[i],axis) for i in ids)/len(ids)
    # Central MCPs and wrist are less sensitive to side-on rotation than
    # thumb and pinky. Do not include any fingertip in this pointer.
    palm=(0,0,5,9,9,13,13,17)
    # Pointing is a separate channel from the pinch midpoint and palm center.
    pointing=(straight(8) and all(folded(i) for i in (12,16,20)) and d(4,8)>.55*span)
    victory=(straight(8) and straight(12) and folded(16) and folded(20) and
             d(8,12)>.43*span and d(8,12)>1.45*d(5,9) and
             max(points[8].y,points[12].y)<min(points[5].y,points[9].y) and
             all(.01<points[i].x<.99 and .01<points[i].y<.99 for i in (5,8,9,12,16,20)))
    # A loaded middle finger must be bent against the thumb. Use depth as a
    # veto when fingertips merely overlap in the camera projection.
    middle_gap=d(4,12)/span
    index_gap=d(4,8)/span
    # Reject ambiguous three-finger pinches. A grab and a flick cannot win
    # the same frame, including when the apparent hand size changes.
    index_clear=index_gap>.37 and index_gap>middle_gap+.09
    tucked=folded(16) or folded(20)
    checks=(middle_gap<.37,abs(getattr(points[4],"z",0)-getattr(points[12],"z",0))*width<.53*span,
            index_clear,d(12,0)<1.18*d(10,0),tucked)
    cocked=all(checks)
    snapped=(middle_gap>.57 and index_gap>.36 and tucked and
             d(12,0)>1.12*d(10,0) and d(12,10)>.245*span)
    # Veto poor observations on acquisition only. A partly occluded hand
    # must not drop a pet that is already being carried.
    def visible(*ids):
        return all(.008<points[i].x<.992 and .008<points[i].y<.992 for i in ids)
    def depth(i,j):
        return abs(getattr(points[i],"z",0)-getattr(points[j],"z",0))*width/span
    pinch_blocked=not visible(4,8) or (index_gap<.36 and depth(4,8)>.49)
    cocked=cocked and visible(4,8,12)
    pointing=pointing and visible(5,8)
    # Enrollment can observe a pose before the normal detector would fire.
    # Require the relevant fingertips, not the wrist or an exact pinky pose.
    flick_probe=(visible(4,8,12) and depth(4,12)<.61 and
                 index_gap>.37 and index_gap>middle_gap+.075 and
                 (checks[3] or tucked) and extended<4)
    # Independent of spread: keep the original grab/flick vetoes unchanged.
    open_palm=(extended==4 and visible(4,5,8,12,16,17,20) and index_gap>.72
               and d(4,9)>.60*span and d(4,5)>.36*span and d(8,20)>.83*span
               and d(5,17)>.55*span and not cocked)
    return dict(state="hand",openPalm=open_palm,_checks=checks,x=1-center("x",(4,8)),y=center("y",(4,8)),
                flickProbe=flick_probe,flickBent=checks[3] and checks[1],
                pinchBlocked=pinch_blocked,
                middlePose=all(checks[1:]) and visible(4,8,12),
                mx=1-points[12].x,my=points[12].y,middleGap=middle_gap,cocked=cocked,
                fired=snapped,ambiguous=index_gap<.31 and middle_gap<=index_gap+.065,
                fx=1-points[8].x,fy=points[8].y,pointing=pointing,victory=victory,
                px=1-center("x",palm),py=center("y",palm),
                gap=index_gap,spread=extended==4 and index_gap>.68)


class PalmOwner:
    """Follow the elected palm, independent of detector order and finger pose."""
    def __init__(self):
        self.last=None
        self.since=self.seen=-10.
        self.locked=False
        self.multi_until=-10.

    def choose(self,result,width,height,now):
        hands=result.hand_landmarks
        if len(hands)>1:
            self.multi_until=now+.72
        if now-self.seen>(.78 if self.locked else .18):
            self.locked=False
            self.last=None
        candidates=[]
        for i,pts in enumerate(hands):
            event=geometry(pts,width,height)
            if event['state']!='hand':
                continue
            labels=result.handedness[i] if i<len(result.handedness) else []
            side=labels[0].category_name if labels and labels[0].score>=.78 else None
            # Wrist and knuckles move much less than fingertips during a flick.
            base=tuple((pts[j].x*width,pts[j].y*height) for j in (0,5,9,13,17))
            candidates.append((pts,event,side,base))

        def match(c):
            if self.last is None:
                return float('inf')
            side,base=self.last
            if side and c[2] and side!=c[2]:
                return float('inf')
            return sum(math.dist(p,q) for p,q in zip(base,c[3]))/5/width

        def wait(message):
            return None,dict(state='none',selectionHint=message)

        if self.locked:
            ranked=sorted((match(c),i) for i,c in enumerate(candidates))
            limit=min(.24,.12+max(0,now-self.seen)*.64)
            if not ranked or ranked[0][0]>limit or (len(ranked)>1 and ranked[1][0]-ranked[0][0]<.042):
                return wait('等待刚才那只手，收手片刻后可重新张掌')
            chosen=candidates[ranked[0][1]]
        else:
            palms=[c for c in candidates if c[1]['openPalm']]
            if len(palms)==1:
                chosen=palms[0]
                if match(chosen)>.10:
                    self.since=now
                self.locked=now-self.since>=.30
            else:
                self.last=None
                if now<self.multi_until and hands:
                    return wait('请只张开一只手的五指，另一只手放松')
                if not candidates:
                    return None,dict(state='none')
                return candidates[0][:2]
        self.last=(chosen[2] or (self.last[0] if self.last else None),chosen[3])
        self.seen=now
        return chosen[:2]


# Adapted from 守一 So1Mate 0e87150 UnityProject/HandWorker/hand.py
# https://github.com/so1lab/So1Mate/blob/0e87150/LICENSE.md
ROOT = Path(os.environ.get("LOCALAPPDATA", ".")) / "SO1" / "Hand-v1"
MODEL = ROOT / "hand_landmarker.task"
DIGEST = "fbc2a30080c3c557093b5ddfc334698132eb341044ccee322ccf8bcf3607cde1"


def provision():
    import subprocess, urllib.request, venv
    ROOT.mkdir(parents=True, exist_ok=True)
    exe = ROOT / "env/Scripts/python.exe"
    if not exe.exists():
        venv.create(ROOT / "env", with_pip=True)
    subprocess.run([str(exe), "-I", "-m", "pip", "install", "--only-binary=:all:",
                    "mediapipe==0.10.32", "cv2-enumerate-cameras==1.4.0",
                    "opencv-contrib-python==5.1.0.95"], check=True)
    with urllib.request.urlopen("https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task",timeout=90) as source:
        data=source.read(12000000)
    if hashlib.sha256(data).hexdigest()!=DIGEST:
        raise ValueError("model checksum mismatch")
    with tempfile.NamedTemporaryFile(dir=ROOT,delete=False) as tmp:
        tmp.write(data)
    os.replace(tmp.name, MODEL)


def run(arg):
    if arg=="install":
        return provision()
    import cv2
    from cv2_enumerate_cameras import enumerate_cameras
    if arg=="list":
        send(state="devices", devices=[dict(index=int(c.index),name=c.name) for c in enumerate_cameras(cv2.CAP_DSHOW)])
        return
    import mediapipe as mp
    from mediapipe.tasks.python import vision, BaseOptions
    data=MODEL.read_bytes()
    if hashlib.sha256(data).hexdigest()!=DIGEST:
        raise ValueError("model checksum mismatch")
    options=vision.HandLandmarkerOptions(base_options=BaseOptions(model_asset_buffer=data),
        running_mode=vision.RunningMode.VIDEO,num_hands=2,min_hand_detection_confidence=.65,
        min_hand_presence_confidence=.60,min_tracking_confidence=.55)
    owner=PalmOwner()
    with vision.HandLandmarker.create_from_options(options) as detector:
        if arg=="check":
            import numpy as np
            frame=mp.Image(image_format=mp.ImageFormat.SRGB,data=np.zeros((480,640,3),dtype=np.uint8))
            send(state="verified", hands=len(detector.detect_for_video(frame,1).hand_landmarks))
            return
        # A closed parent pipe must not leave the camera active after a host crash.
        def parent_watch():
            try:
                sys.stdin.buffer.read()
            finally:
                os._exit(0)
        threading.Thread(target=parent_watch,daemon=True).start()
        cap=cv2.VideoCapture(int(arg),cv2.CAP_DSHOW)
        try:
            cap.set(cv2.CAP_PROP_FRAME_WIDTH,640)
            cap.set(cv2.CAP_PROP_FRAME_HEIGHT,480)
            last=0
            while cap.isOpened():
                start=time.monotonic()
                ok,frame=cap.read()
                if not ok: break
                last=max(last+1,int(time.monotonic()*1000))
                image=mp.Image(image_format=mp.ImageFormat.SRGB,data=cv2.cvtColor(frame,cv2.COLOR_BGR2RGB))
                result=detector.detect_for_video(image,last)
                _,event=owner.choose(result,image.width,image.height,start)
                event.pop('_checks',None)
                send(**event,at=int(time.time()*1000),sampleMs=last)
                time.sleep(max(0,1/30-(time.monotonic()-start)))
        finally:
            cap.release()
        send(state="blocked")


if __name__=="__main__":
    run(sys.argv[1])
