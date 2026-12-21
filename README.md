# Picloop 🎀

A virtual photo booth for up to four friends in different places. The host picks a
room size (2, 3, or 4 people; default 4), shares the 6-character code (or link), and
everyone appears together in a themed photobooth frame — side-by-side for 2, two on
top + one bottom-center for 3, a 2×2 grid for 4. Pick a theme, hit the 4-shot strip
button, and everyone counts down together.

Sister project to Wanderloop / Fareloop / Linkloop — powder blue, original pink, bow logo.

## Run it

```sh
npm start          # http://localhost:3000  (camera needs localhost or HTTPS)
npm test           # 19 tests
```

Open the page, enter your name, pick a room size, create a room, send the link to
your friends. Solo? Add up to 3 clearly-labeled animated demo buddies (first can be
an uploaded photo) to fill the booth and test every layout alone — they step aside
as real friends join.

## How it works

- **Signaling:** the Node server (zero dependencies) creates rooms (host-chosen
  capacity 2/3/4, default 4; rooms expire in 2h) and relays WebRTC offer/answer/ICE
  over Server-Sent Events + POST. Peers have names, colors, and slots; join returns
  the existing peer list, offers/answers/ICE are targeted by peer id, theme/capture
  broadcast to everyone, and `peer-left` is broadcast when someone leaves. The newest
  joiner offers to each existing peer, so there is no glare as the mesh grows.
- **Video:** full-mesh peer-to-peer WebRTC — one `RTCPeerConnection` per other person
  (max 3 connections each at capacity 4). The server never sees video or photos.
- **Compositing:** everyone's video is drawn on a canvas inside the theme frame in an
  adaptive layout (1 centered, 2 side-by-side, 3 = two top + one bottom-center,
  4 = 2×2), ordered by slot so every device draws the same picture, with a name label
  under each face. Capture is synced: whoever taps shoot broadcasts a signal so
  everyone runs the same 3-2-1 countdown.
- **Greenscreen:** chroma-key mode removes a green backdrop (tolerance slider, soft edge,
  green despill) per person and composites each of you over the theme background.
- **Output:** classic 4-shot strip or single shot, downloaded as PNG from your device.

## Honest limitations

- **TURN:** only a public STUN server is configured. On strict/symmetric NATs (some
  corporate/school networks, some mobile carriers) the peer connection may fail; a TURN
  relay (e.g. coturn, or a hosted TURN service) is the fix and is not included.
- **Background removal without a green screen** needs an on-device segmentation model
  (MediaPipe Selfie Segmentation is the planned option). It is *not* faked here — modes
  are "no key" or real chroma key.
- **Mesh ceiling:** full mesh means each person uploads their video once per other
  person, so it tops out around 4–6 people. Beyond that an SFU (mediasoup/LiveKit)
  is the right architecture — see ARCHITECTURE.md. Capacity is capped at 4 on purpose.
- Multi-device behavior (real cameras, NAT traversal, capture sync timing) needs
  testing on real devices/networks; signaling, rooms/capacity, targeted relay,
  peer-left, chroma math, and layouts are unit-tested, and the server was
  smoke-tested end to end.
- Rooms are in-memory: a server restart drops them. Fine for a booth session.

## Themes

Seoul Cafe · Y2K Digicam · Paris · Beach Sunset · Birthday Confetti · Spring Picnic —
canvas-drawn backgrounds, frame colors, stickers (hearts/stars/bows/confetti), captions.
Theme changes sync to everyone in the room.

## Deploy

`render.yaml` is a Render free-tier blueprint (sleeps when idle; HTTPS included, which
cameras require). `Dockerfile` included. No env secrets needed.
