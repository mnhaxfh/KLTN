import { useState } from "react";
import {
  AuthenticatedPdf,
  Button,
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@app/ui";

interface Props {
  isOpen: boolean;
  onClose: () => void;
  pdfUrl: string;
  title?: string;
}
export default function PdfViewerModal({
  isOpen,
  onClose,
  pdfUrl,
  title = "Phiếu tư vấn khám bệnh",
}: Props) {
  const [reload, setReload] = useState(0);
  return (
    <Dialog
      open={isOpen}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent className="max-w-5xl [&_button]:min-h-11">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>
            Phiếu tư vấn được tải qua tài khoản đã đăng nhập.
          </DialogDescription>
        </DialogHeader>
        <Button
          type="button"
          variant="outline"
          onClick={() => setReload((value) => value + 1)}
          className="mb-3 min-h-11"
        >
          Tải lại phiếu
        </Button>
        {isOpen && (
          <AuthenticatedPdf
            key={`${pdfUrl}:${reload}`}
            src={pdfUrl}
            title={title}
            className="w-full"
            style={{ height: "65dvh", border: "none" }}
            aria-label={`Xem ${title}`}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}
