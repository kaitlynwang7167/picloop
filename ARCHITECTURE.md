# Picloop architecture

## Signaling
Rooms live in an in-memory registry (`src/rooms.js`): 6-char unambiguous codes,
host-chosen capacity 2/3/4 (default 4), 2h TTL with sweep. Each peer gets an id,
a display name, a color, and a slot (lowest free slot, reused after someone leaves)
— slot order is the booth layout order on every device. Clients join via POST
(join returns the existing peer list), then hold an SSE stream
(`GET /rooms/:code/events`) for inbound messages and POST outbound ones
(`/rooms/:code/signal`). Messages queue if a peer has not subscribed yet, so the
join/offer race cannot lose an offer. Message types: `peer-joined`, `peer-left`,
`offer`, `answer`, `ice`, `theme`, `capture`. Offer/answer/ICE carry a `to` peer id
and are relayed only to that peer; theme/capture broadcast to all other peers.
Glare rule: the newest joiner initiates an offer to each existing peer, and existing
peers never offer to the joiner — so each pair has exactly one initiator, with no
perfect-negotiation complexity, at any room size. Leaving (explicit POST or tab
close via sendBeacon) broadcasts `peer-left`; everyone else closes that one mesh
connection and the layout reflows.

## P2P mesh vs SFU
Up to 4 people, full-mesh P2P is optimal: each client holds one `RTCPeerConnection`
per other person (max 3), no media server cost, lowest latency, and video never
touches our infra (privacy + cost). The cost is upload: each person sends their
video once per other person, so per-client upload and total connections grow
quadratically — mesh realistically tops out around 4–6 participants, sooner on
weak uplinks. That is why capacity is capped at 4. Scaling past ~4–6 would need an
SFU (mediasoup/LiveKit): everyone uploads once to the SFU, which forwards streams
(and can do simulcast/SVC layer selection). The signaling layer (rooms, peer list,
targeted relay) would survive that change; only media routing moves.
Known gap: STUN-only ICE, now per mesh connection — with 4 people there are 6 pair
connections, so the chance one pair hits a strict NAT is higher than at 2. TURN
(coturn credentials in the `iceServers` list) is the fix and is not included.

## Compositing pipeline
Per animation frame: theme background → each person's video cover-cropped into their
layout cell (`boothLayout` in `src/shared.js`: 1 centered, 2 side-by-side,
3 = two top + one bottom-center, 4 = 2×2 grid) → name label under each face →
stickers → caption. People are ordered by slot, so every device composites the same
arrangement. Local preview is mirrored (selfie view); remotes are not. Demo buddies
fill empty cells up to capacity for solo layout testing and step aside as real
peers join. Chroma mode runs each person's video through a 320×240 offscreen canvas,
`applyChromaKey` (green dominance vs tolerance, feathered alpha, despill cap) on
`ImageData`, then draws the keyed result over the theme — per person, sequentially
reusing one key canvas. Keying at reduced resolution is the perf/quality trade-off;
edges are softened by the feather, and cost scales with headcount.
True background replacement without a green screen requires segmentation
(MediaPipe Selfie Segmentation, WASM) — documented future work, deliberately not
simulated.

## Capture sync
Tapping shoot broadcasts a `capture` signal; every client runs the same countdown
and snapshots its local canvas. Each side composites from its own copy of all the
video streams, so everyone gets a strip without uploading anything. Clock skew
means frames may differ by a few hundred ms — acceptable for a booth, noted honestly.

## Privacy
Video is encrypted peer-to-peer (DTLS-SRTP). The server sees only room codes and
signaling metadata. Photos exist only in the browser until the user downloads the
PNG. No accounts, no storage, rooms evaporate on expiry/restart.
