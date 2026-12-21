# Picloop 🎀

A virtual photo booth for two friends in different places. Create a room, share the
6-character code (or link), and you appear side-by-side in a themed photobooth frame.
Pick a theme, hit the 4-shot strip button, and both sides count down together.

Sister project to Wanderloop / Fareloop / Linkloop — powder blue, original pink, bow logo.

## Run it

```sh
npm start          # http://localhost:3000  (camera needs localhost or HTTPS)
npm test           # 12 tests
```

Open the page, create a room, send the link to a friend. Solo? The right panel is a
clearly-labeled animated "demo buddy" (or upload a photo) so the booth is testable alone.

## How it works

- **Signaling:** the Node server (zero dependencies) creates rooms and relays WebRTC
  offer/answer/ICE messages over Server-Sent Events + POST. Max 2 peers, rooms expire in 2h.
- **Video:** peer-to-peer WebRTC (`getUserMedia` + `RTCPeerConnection`). The server never
  sees video or photos.
- **Compositing:** both videos are drawn side-by-side on a canvas inside the theme frame,
  with stickers and a caption. Capture is synced: whoever taps shoot sends a signal so
  both sides run the same 3-2-1 countdown.
- **Greenscreen:** chroma-key mode removes a green backdrop (tolerance slider, soft edge,
  green despill) and composites you over the theme background.
- **Output:** classic 4-shot strip or single shot, downloaded as PNG from your device.

## Honest limitations

- **TURN:** only a public STUN server is configured. On strict/symmetric NATs (some
  corporate/school networks, some mobile carriers) the peer connection may fail; a TURN
  relay (e.g. coturn, or a hosted TURN service) is the fix and is not included.
- **Background removal without a green screen** needs an on-device segmentation model
  (MediaPipe Selfie Segmentation is the planned option). It is *not* faked here — modes
  are "no key" or real chroma key.
- Two-device behavior (real cameras, NAT traversal, capture sync timing) needs testing
  on two real devices/networks; the signaling, rooms, chroma math, and strip layout are
  unit-tested, and the server was smoke-tested end to end.
- Rooms are in-memory: a server restart drops them. Fine for a booth session.

## Themes

Seoul Cafe · Y2K Digicam · Paris · Beach Sunset · Birthday Confetti · Spring Picnic —
canvas-drawn backgrounds, frame colors, stickers (hearts/stars/bows/confetti), captions.
Theme changes sync to your friend.

## Deploy

`render.yaml` is a Render free-tier blueprint (sleeps when idle; HTTPS included, which
cameras require). `Dockerfile` included. No env secrets needed.
