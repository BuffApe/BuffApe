// The screens' medium picture: the file loaded through uploads (`Thumb` in `parts.tsx`).
import { Picture } from '../parts.tsx';
import { useMediaSrc } from './files.ts';

export function MediaThumb({
  uploadId,
  small,
}: {
  uploadId?: string | undefined;
  small?: boolean;
}) {
  return <Picture src={useMediaSrc(uploadId)} small={small ?? false} />;
}
