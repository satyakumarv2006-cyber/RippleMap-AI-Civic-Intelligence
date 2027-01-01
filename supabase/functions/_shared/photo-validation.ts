// This is a basic binary-format check, not a full image decoder
// or malware scanner. Never trust the client MIME type alone.
export async function photoHasExpectedSignature(photo: File): Promise<boolean> {
  const header = new Uint8Array(
    await photo.slice(0, 20).arrayBuffer()
  );

  const matchesAt = (offset: number, expected: number[]): boolean =>
    expected.every((byte, index) => header[offset + index] === byte);

  switch (photo.type) {
    case "image/jpeg": {
      // JPEG start-of-image marker and the next marker prefix.
      if (photo.size < 5 || !matchesAt(0, [0xff, 0xd8, 0xff])) {
        return false;
      }

      const end = new Uint8Array(
        await photo.slice(-2).arrayBuffer()
      );

      return end[0] === 0xff && end[1] === 0xd9;
    }

    case "image/png": {
      // PNG signature followed by the mandatory IHDR chunk.
      if (
        photo.size < 45 ||
        !matchesAt(0, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]) ||
        !matchesAt(8, [0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52])
      ) {
        return false;
      }

      // PNG must terminate with its zero-length IEND chunk.
      const end = new Uint8Array(
        await photo.slice(-12).arrayBuffer()
      );
      const iend = [0, 0, 0, 0, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82];

      return iend.every((byte, index) => end[index] === byte);
    }

    case "image/webp": {
      // WebP is a RIFF container with a WEBP identifier.
      if (
        photo.size < 20 ||
        !matchesAt(0, [0x52, 0x49, 0x46, 0x46]) ||
        !matchesAt(8, [0x57, 0x45, 0x42, 0x50])
      ) {
        return false;
      }

      const view = new DataView(header.buffer);
      const riffSize = view.getUint32(4, true);
      const chunkSize = view.getUint32(16, true);

      const knownChunk =
        matchesAt(12, [0x56, 0x50, 0x38, 0x20]) || // VP8
        matchesAt(12, [0x56, 0x50, 0x38, 0x4c]) || // VP8L
        matchesAt(12, [0x56, 0x50, 0x38, 0x58]);   // VP8X

      return (
        knownChunk &&
        riffSize + 8 === photo.size &&
        chunkSize > 0 &&
        20 + chunkSize + (chunkSize % 2) <= photo.size
      );
    }

    default:
      return false;
  }
}

