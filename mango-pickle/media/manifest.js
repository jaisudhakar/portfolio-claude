window.MANIFEST = {
  "note": "Written by production/tools/build_media.py. Scenes with ready:false show a 'Footage pending' plate on the page.",
  "scenes": {
    "intro": {
      "ready": true,
      "variants": {
        "landscape": {
          "w": 1764,
          "h": 1176,
          "mp4": "media/intro/intro-landscape.mp4",
          "webm": "media/intro/intro-landscape.webm",
          "poster": "media/intro/intro-landscape-end.webp",
          "matte": "media/intro/intro-landscape-matte.webp",
          "bbox": [
            0.1403,
            0.1483,
            0.8597,
            0.8169
          ],
          "fruitTop": 0.193,
          "rimY": 0.3142,
          "coverUntil": 0.2496,
          "blend": 0.2496
        }
      }
    },
    "process": {
      "ready": true,
      "w": 1440,
      "h": 1440,
      "count": 257,
      "sizes": [
        720,
        1080
      ],
      "path": "media/process/{size}/{n}.webp",
      "bbox": [
        0,
        0,
        1,
        1
      ],
      "steps": [
        0.0,
        0.1603,
        0.6478
      ]
    },
    "mango": {
      "ready": true,
      "kind": "still",
      "w": 764,
      "h": 764,
      "src": "media/still/mango-hang.webp",
      "pivot": [
        0.3992,
        0.0092
      ],
      "bbox": [
        0,
        0,
        1,
        1
      ]
    },
    "jar": {
      "ready": true,
      "w": 1176,
      "h": 1764,
      "count": 153,
      "sizes": [
        720,
        1080
      ],
      "path": "media/jar/{size}/{n}.webp",
      "bbox": [
        0.1814,
        0.1222,
        0.8177,
        0.9028
      ]
    }
  }
};
