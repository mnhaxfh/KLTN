import { useState } from "react";
import { Button } from "../Button";
import { ImageViewer, type ImageViewerImage } from "../ImageViewer";

/** No fake clinical data outside this example; callers supply their authorized image renderer. */
export function ImageViewerExample() {
  const [open, setOpen] = useState(false);
  const sample: ImageViewerImage = { id: "example-current", label: "Hiện tại", caption: "Ảnh minh họa thao tác thu phóng và kéo.",
    renderImage: props => <svg {...props} viewBox="0 0 800 480" role="img" aria-label="Ảnh minh họa"><rect width="800" height="480" className="fill-muted" /><circle cx="400" cy="240" r="120" className="fill-primary-soft stroke-primary" /><path d="M280 240h240M400 120v240" className="stroke-primary" /></svg> };
  return <><Button type="button" onClick={() => setOpen(true)}>Xem ảnh minh họa</Button><ImageViewer open={open} onOpenChange={setOpen} image={sample} /></>;
}
