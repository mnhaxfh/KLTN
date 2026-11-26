// packages/ui/src/index.ts â€” Design system exports
// â”€â”€â”€ Utilities â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
export { cn } from "./utils";
export { UIProvider, useUI } from './UIProvider';
export { AuthenticatedUIProvider } from './AuthenticatedUIProvider';
export { AccountMenu } from './AccountMenu';
export { DentAiShell } from './DentAiShell';
export type { ShellItem } from './DentAiShell';
export { SsoStatus } from './SsoStatus';
export { BreadCrumb } from 'primereact/breadcrumb';
export { UI_LOCALE, VI_LOCALE } from './locale';
export { CompatButton, compatButtonVariants } from './CompatButton';
export type { CompatButtonProps } from './CompatButton';
export { Calendar } from 'primereact/calendar';
export { Message } from 'primereact/message';
export { DataTable } from 'primereact/datatable';
export { Column } from 'primereact/column';
export { Paginator } from 'primereact/paginator';
export { Dropdown } from 'primereact/dropdown';
export { Tag } from 'primereact/tag';
export { Avatar } from 'primereact/avatar';
export { TabMenu } from 'primereact/tabmenu';
export { Sidebar } from 'primereact/sidebar';
export { RadioButton } from 'primereact/radiobutton';
export { Checkbox } from 'primereact/checkbox';
export { ProgressBar } from 'primereact/progressbar';
export { CallStage } from './CallStage';
export { ConclusionPanel } from './ConclusionPanel';
export type { ConclusionPanelProps } from './ConclusionPanel';
export { AiInsightCard } from './AiInsightCard';
export type { AiInsightCardProps, AiInsightGroup, AiInsightLine, AiInsightStatus } from './AiInsightCard';
export { Timeline } from './Timeline';
export type { TimelineProps, TimelineItem } from './Timeline';
export { ImageViewer } from './ImageViewer';
export type { ImageViewerProps, ImageViewerImage } from './ImageViewer';
export { AppointmentAttendance } from './AppointmentAttendance';
export { RoomJoinNotice, roomJoinWindowMessage } from './RoomJoinNotice';
export { observeJoinWindow, useJoinWindowRefresh } from './useJoinWindowRefresh';
export { NoShowDialog } from './NoShowDialog';
export type { CallStatus } from './CallStage';

// â”€â”€â”€ Primitives â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
export { Button, buttonVariants } from "./Button";
export type { ButtonProps } from "./Button";
export { Disclosure } from './Disclosure';
export type { DisclosureProps } from './Disclosure';

export { Input, Textarea } from "./Input";
export type { InputProps, TextareaProps } from "./Input";

export {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
  CardFooter,
} from "./Card";

export { Badge, badgeVariants } from "./Badge";
export type { BadgeProps, BadgeVariant } from "./Badge";

export { Tabs, TabsList, TabsTrigger, TabsContent } from "./Tabs";

export {
  Dialog,
  DialogTrigger,
  DialogPortal,
  DialogOverlay,
  DialogClose,
  DialogContent,
  DialogHeader,
  DialogFooter,
  DialogTitle,
  DialogDescription,
} from "./Dialog";

export { Skeleton, SkeletonText, SkeletonCard } from "./Skeleton";
export type { SkeletonProps } from "./Skeleton";

export { ChatBubble } from "./ChatBubble";
export type { ChatBubbleProps } from "./ChatBubble";

// â”€â”€â”€ App-level shared components â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
export { RequireAuth } from "./RequireAuth";
export { AIResultCard } from "./AIResultCard";
export { AuthenticatedImage } from "./AuthenticatedImage";
export { AuthenticatedPdf } from "./AuthenticatedPdf";
export { NotificationBell } from "./NotificationBell";
export { DeferredContent } from './DeferredContent';
export { formatVietnamAppointmentDate, formatVietnamAppointmentDateTime, formatVietnamDateTime, formatVietnamTime } from "./dateTime";

export { A4Sheet } from "./A4Sheet";
export { ConsultationReportDocument, reportImageUrl } from "./ConsultationReportDocument";
export { ConsultationReportView } from "./ConsultationReportView";
export { paginateConsultationReport } from "./consultationReport";
export type { ReportSnapshot, ReportSource } from "./consultationReport";
export type { ConsultationReportViewProps } from "./ConsultationReportView";
export * from './DentAiIcons';
export type { A4SheetProps } from "./A4Sheet";
