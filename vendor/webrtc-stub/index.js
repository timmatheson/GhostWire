// WebRTC is only needed to reach in-browser WebTorrent peers. The real polyfill
// ships a host-only native addon, which breaks cross-platform packaging, so
// Ghostwire talks TCP/uTP/webseed only.
export const RTCPeerConnection = undefined
export const RTCSessionDescription = undefined
export const RTCIceCandidate = undefined
export const RTCIceTransport = undefined
export const RTCDataChannel = undefined
export default {}
