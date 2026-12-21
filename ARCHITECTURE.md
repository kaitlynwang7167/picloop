# Picloop architecture

## Signaling
Rooms live in an in-memory registry (`src/rooms.js`): 6-char unambiguous codes, max
2 peers, 2h TTL with sweep. Clients join via POST, then hold an SSE stream
(`GET /rooms/:code/events`) for inbound messages and POST outbound ones
(`/rooms/:code/signal`). Messages queue if a peer has not subscribed yet, so the
join/offer race cannot lose the offer. Message types: `peer-joined`, `offer`,
`answer`, `ice`, `theme`, `capture`. The second joiner is the WebRTC initiator
(avoids glare without perfect-negotiation complexity at 2 peers).

## P2P vs SFU
At exactly 2 peers, full-mesh P2P is optimal: one `RTCPeerConnection`, no media
server cost, lowest latency, and video never touches our infra (privacy + cost).
Scaling past ~4 participants would need an SFU (mediasoup/LiveKit) — mesh upload
grows O(n²). The signaling layer would survive that change; only media routing moves.
Known gap: STUN-only ICE. Strict NATs need TURN; adding coturn credentials to the
`iceServers` list is the whole change.

## Compositing pipeline
Per animation frame: theme background → each person's video cover-cropped into their
half of the frame → stickers → caption. Local preview is mirrored (selfie view);
remote is not. Chroma mode runs the video through a 320×240 offscreen canvas,
`applyChromaKey` (green dominance vs tolerance, feathered alpha, despill cap) on
`ImageData`, then draws the keyed result over the theme. Keying at reduced
resolution is the perf/quality trade-off; edges are softened by the feather.
True background replacement without a green screen requires segmentation
(MediaPipe Selfie Segmentation, WASM) — documented future work, deliberately not
simulated.

## Capture sync
Tapping shoot sends a `capture` signal; both clients run the same countdown and
snapshot their local canvas. Each side composites from its own copy of both video
streams, so both get a strip without uploading anything. Clock skew means frames
may differ by a few hundred ms — acceptable for a booth, noted honestly.

## Privacy
Video is encrypted peer-to-peer (DTLS-SRTP). The server sees only room codes and
signaling metadata. Photos exist only in the browser until the user downloads the
PNG. No accounts, no storage, rooms evaporate on expiry/restart.
