import { createContext, useContext, type ReactNode } from 'react';
import * as Lucide from 'lucide-react';
import type { LucideIcon, LucideProps } from 'lucide-react';

const DentAiIconsContext = createContext(false);

/** Bác sĩ và bệnh nhân dùng cùng Material Symbols với dentAI. */
export function DentAiIconProvider({children}: {children: ReactNode}) {
  return <DentAiIconsContext.Provider value={true}>{children}</DentAiIconsContext.Provider>;
}

function symbol(fallback: LucideIcon, name: string) {
  function Icon(props: LucideProps) {
    const enabled = useContext(DentAiIconsContext);
    if (!enabled) {
      const Original = fallback;
      return <Original {...props} />;
    }
    const utilitySize = props.className?.match(/(?:^|\s)(?:size|w|h)-(\d+(?:\.\d+)?)(?:\s|$)/)?.[1];
    const size = props.size ?? (utilitySize ? Number(utilitySize) * 4 : 24);
    return <span aria-hidden={props['aria-hidden'] ?? !props['aria-label']} aria-label={props['aria-label']}
      className={`dentai-material-symbol ${props.className || ''}`}
      style={{fontSize:size, width:size, height:size, color:props.color, ...props.style}}
      >{name}</span>;
  }
  Icon.displayName = `DentAiIcon(${name})`;
  return Icon;
}

export const AlertCircle = symbol(Lucide.AlertCircle, 'error');
export const AlertTriangle = symbol(Lucide.AlertTriangle, 'warning');
export const ArrowLeft = symbol(Lucide.ArrowLeft, 'arrow_back');
export const AudioLines = symbol(Lucide.AudioLines, 'graphic_eq');
export const BadgeCheck = symbol(Lucide.BadgeCheck, 'verified');
export const Bell = symbol(Lucide.Bell, 'notifications');
export const BrainCircuit = symbol(Lucide.BrainCircuit, 'neurology');
export const CalendarClock = symbol(Lucide.CalendarClock, 'calendar_month');
export const CalendarDays = symbol(Lucide.CalendarDays, 'calendar_month');
export const CalendarPlus = symbol(Lucide.CalendarPlus, 'edit_calendar');
export const CircleHelp = symbol(Lucide.CircleHelp, 'help');
export const Lightbulb = symbol(Lucide.Lightbulb, 'lightbulb');
export const LockKeyhole = symbol(Lucide.LockKeyhole, 'lock');
export const Moon = symbol(Lucide.Moon, 'dark_mode');
export const ScanSearch = symbol(Lucide.ScanSearch, 'image_search');
export const SunMedium = symbol(Lucide.SunMedium, 'light_mode');
export const VideoOff = symbol(Lucide.VideoOff, 'videocam_off');
export const CalendarCheck = symbol(Lucide.CalendarCheck, 'event_available');
export const Camera = symbol(Lucide.Camera, 'photo_camera');
export const CameraOff = symbol(Lucide.CameraOff, 'no_photography');
export const Captions = symbol(Lucide.Captions, 'closed_caption');
export const Check = symbol(Lucide.Check, 'check');
export const CheckCircle2 = symbol(Lucide.CheckCircle2, 'check_circle');
export const ChevronDown = symbol(Lucide.ChevronDown, 'expand_more');
export const ChevronUp = symbol(Lucide.ChevronUp, 'expand_less');
export const ChevronLeft = symbol(Lucide.ChevronLeft, 'chevron_left');
export const ChevronRight = symbol(Lucide.ChevronRight, 'chevron_right');
export const CircleCheck = symbol(Lucide.CircleCheck, 'check_circle');
export const ClipboardPlus = symbol(Lucide.ClipboardPlus, 'clinical_notes');
export const Clock = symbol(Lucide.Clock, 'schedule');
export const Hash = symbol(Lucide.Hash, 'tag');
export const ClipboardList = symbol(Lucide.ClipboardList, 'clinical_notes');
export const Clock3 = symbol(Lucide.Clock3, 'schedule');
export const Copy = symbol(Lucide.Copy, 'content_copy');
export const Dentistry = symbol(Lucide.Scan, 'dentistry');
export const Download = symbol(Lucide.Download, 'download');
export const Eye = symbol(Lucide.Eye, 'visibility');
export const FilePlus2 = symbol(Lucide.FilePlus2, 'note_add');
export const FileSpreadsheet = symbol(Lucide.FileSpreadsheet, 'table_view');
export const FileText = symbol(Lucide.FileText, 'description');
export const Filter = symbol(Lucide.Filter, 'filter_alt');
export const Folder = symbol(Lucide.Folder, 'inventory_2');
export const FolderShared = symbol(Lucide.Folder, 'folder_shared');
export const History = symbol(Lucide.History, 'history');
export const ImageIcon = symbol(Lucide.ImageIcon, 'image');
export const ImagePlus = symbol(Lucide.ImagePlus, 'add_photo_alternate');
export const LayoutDashboard = symbol(Lucide.LayoutDashboard, 'dashboard');
export const Loader2 = symbol(Lucide.Loader2, 'progress_activity');
export const LoaderCircle = symbol(Lucide.LoaderCircle, 'progress_activity');
export const LogOut = symbol(Lucide.LogOut, 'logout');
export const Menu = symbol(Lucide.Menu, 'menu');
export const MessageSquare = symbol(Lucide.MessageSquare, 'forum');
export const Mic = symbol(Lucide.Mic, 'mic');
export const MicOff = symbol(Lucide.MicOff, 'mic_off');
export const MoreHorizontal = symbol(Lucide.MoreHorizontal, 'more_horiz');
export const OralDisease = symbol(Lucide.Scan, 'oral_disease');
export const PanelRightClose = symbol(Lucide.PanelRightClose, 'right_panel_close');
export const PanelRightOpen = symbol(Lucide.PanelRightOpen, 'right_panel_open');
export const Phone = symbol(Lucide.Phone, 'call');
export const PhoneOff = symbol(Lucide.PhoneOff, 'call_end');
export const Plus = symbol(Lucide.Plus, 'add');
export const Printer = symbol(Lucide.Printer, 'print');
export const RefreshCw = symbol(Lucide.RefreshCw, 'refresh');
export const Save = symbol(Lucide.Save, 'save');
export const Scan = symbol(Lucide.Scan, 'radiology');
export const ScanLine = symbol(Lucide.ScanLine, 'radiology');
export const Scroll = symbol(Lucide.Scroll, 'article');
export const Search = symbol(Lucide.Search, 'search');
export const Settings = symbol(Lucide.Settings, 'settings');
export const ShieldPlus = symbol(Lucide.ShieldPlus, 'health_and_safety');
export const SlidersHorizontal = symbol(Lucide.SlidersHorizontal, 'tune');
export const Sparkles = symbol(Lucide.Sparkles, 'auto_awesome');
export const Stethoscope = symbol(Lucide.Stethoscope, 'stethoscope');
export const Trash2 = symbol(Lucide.Trash2, 'delete');
export const Upload = symbol(Lucide.Upload, 'upload');
export const UserMinus = symbol(Lucide.UserMinus, 'person_remove');
export const UserRound = symbol(Lucide.UserRound, 'person');
export const Users = symbol(Lucide.Users, 'group');
export const Video = symbol(Lucide.Video, 'videocam');
export const Wifi = symbol(Lucide.Wifi, 'wifi');
export const X = symbol(Lucide.X, 'close');
export const XCircle = symbol(Lucide.XCircle, 'cancel');
export const ZoomIn = symbol(Lucide.ZoomIn, 'zoom_in');
