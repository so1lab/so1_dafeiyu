# From so1lab/So1Mate 0e87150, UnityProject/HandWorker/test_palm_wake.py
import sys
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'component'))
import unittest
from types import SimpleNamespace
from hand import geometry

class PalmWake(unittest.TestCase):
    def setUp(self):
        self.p=[(320,375),(280,345),(250,326),(224,310),(199,286)]
        for x,dx,h in [(273,-24,130),(305,-5,145),(337,14,134),(370,31,108)]:
            self.p.extend((x+dx*u,265-u*h) for u in (0,.42,.72,1))
    def frame(self,flip=False):
        pts=[SimpleNamespace(x=(640-x if flip else x)/640,y=y/480,z=0) for x,y in self.p]
        return geometry(pts,640,480)
    def test_both_hands(self):
        for flip in (True,False):
            f=self.frame(flip)
            self.assertTrue(f['openPalm'] and f['spread'])
            self.assertFalse(f['victory'] or f['pointing'] or f['cocked'])
    def test_v(self):
        self.p[16]=self.p[20]=(340,306)
        self.assertTrue(self.frame()['victory'])
        self.assertFalse(self.frame()['openPalm'])
    def test_grab(self):
        self.p[4]=self.p[8]
        self.assertFalse(self.frame()['openPalm'])
    def test_thumb_folded(self):
        self.p[4]=(311,287)
        self.assertFalse(self.frame()['openPalm'])
    def test_cropped(self):
        self.p[12]=(290,1)
        self.assertFalse(self.frame()['openPalm'])

class TwoHands(unittest.TestCase):
    def setUp(self):
        from hand import PalmOwner
        self.owner=PalmOwner()
        pose=PalmWake()
        pose.setUp()
        def build(offset,closed):
            pts=[SimpleNamespace(x=(x+offset)/640,y=y/480,z=0) for x,y in pose.p]
            if closed:
                pts[4]=pts[8]
            return pts
        self.left=build(-145,False)
        self.right=build(145,False)
        self.pinch=build(-145,True)
        self.rest=build(145,True)

    def choose(self,now,*hands):
        labels=[[SimpleNamespace(score=.97,category_name='Left' if p[0].x<.5 else 'Right')] for p in hands]
        sample=SimpleNamespace(hand_landmarks=hands,handedness=labels)
        return self.owner.choose(sample,640,480,now)[0]

    def test_unique_palm_either_order(self):
        self.assertIs(self.choose(0,self.rest,self.left),self.left)
        self.assertIs(self.choose(.05,self.left,self.rest),self.left)
        self.assertIs(self.choose(.1,self.right,self.pinch),self.right)
    def test_ambiguous(self):
        self.assertIsNone(self.choose(0,self.left,self.right))
        self.assertIsNone(self.choose(.1,self.rest,self.pinch))
    def test_owner(self):
        for i in range(12):
            pair=[self.rest,self.left] if i%2 else [self.left,self.rest]
            self.assertIs(self.choose(i*.04,*pair),self.left)
        self.assertIs(self.choose(.48,self.right,self.pinch),self.pinch)
        self.assertIs(self.choose(.52,self.left,self.right),self.left)
        self.assertIsNone(self.choose(.56,self.right))
        self.assertIs(self.choose(.63,self.pinch),self.pinch)
        self.assertIsNone(self.choose(.91,self.right))
        self.assertIs(self.choose(1.5,self.right),self.right)
    def test_single_direct(self):
        self.assertIs(self.choose(0,self.pinch),self.pinch)
    def test_missing_labels_overlap(self):
        sample=SimpleNamespace(hand_landmarks=[self.left],handedness=[])
        for i in range(12):
            self.owner.choose(sample,640,480,i*.04)
        sample.hand_landmarks=[self.pinch,self.left]
        self.assertIsNone(self.owner.choose(sample,640,480,.49)[0])
