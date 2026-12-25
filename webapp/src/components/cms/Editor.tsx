"use client";

import { SelectField } from "@/components/ui/SelectField";
import { useEditor, useEditorState, EditorContent } from "@tiptap/react";
import type { Editor as TiptapEditor, Range } from "@tiptap/core";
import { NodeSelection, Selection } from "@tiptap/pm/state";
import { BubbleMenu } from "@tiptap/react/menus";
import StarterKit from "@tiptap/starter-kit";
import { SymbolInput } from "./extensions/SymbolInput";
import { Markdown, type MarkdownStorage } from "tiptap-markdown";
import RawMarkdownEditor from "./RawMarkdownEditor";
import {
  applyEditableFrontmatter,
  editableFrontmatter,
} from "./editable-frontmatter";
import { Transaction } from "@codemirror/state";
import { historyField } from "@codemirror/commands";
import { captureRichHistory, restoreRichHistory } from "./editor-reload-history";
import { EditorView as MarkdownEditorView } from "@codemirror/view";
import { markdownScrollOffset, restoreRichScroll, scrollWithinPane } from "./editor-scroll";
import BrowserDraftRecovery from "./BrowserDraftRecovery";
import ImportMarkdownDialog from "./ImportMarkdownDialog";
import StudioReload from "./StudioReload";
import { checkStudioVersion, needsReload, requestStudioReload, studioHeaders } from "@/lib/studio-version";
import { useBrowserDrafts, type BrowserDraft } from "./useBrowserDrafts";
import {
  markdownTableExtensions,
  validateMarkdownTableRoundTrip,
} from "./extensions/MarkdownTable";
import TableToolbar from "./TableToolbar";
import MediaPanel from "./MediaPanel";
import { ImageDetailsGestures } from "./ImageDetailsDialog";
import { DiffImageGestures } from "./DiffImages";
import {
  MarkdownImage,
  validateMarkdownImageRoundTrip,
} from "./extensions/MarkdownImage";
import { articleSlug, mediaInventory } from "@/lib/article-media";
import { importImageUrl } from "@/lib/import-image";
import { editorialFolderValues } from "@/lib/editorial-folders";
import { editorialSectionDivisions } from "@/lib/editorial-taxonomy";
import { EditorialFolderLabels } from "./EditorialFolderPicker";
import EditorialFolderMenu from "./EditorialFolderMenu";
import { useRouter } from "next/navigation";
import { notifyStudioDashboardChanged } from "@/lib/studio-dashboard-events";
import {
  useState,
  useRef,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useMemo,
  useCallback,
  useSyncExternalStore,
  lazy,
  Suspense,
} from "react";
import { diffLines } from "diff";
import {
  parseArticleDocument,
  stringifyArticleDocument,
  type ArticleDocument,
} from "@/lib/article-document";
import { stripArticleTitle } from "@/lib/article-title";
import {
  saveMarkdownFile,
  confirmArticleSave,
  moveMarkdownFile,
  removeArticleMedia,
  rejectArticleRevision,
  loadArticleComparison,
  loadArticleRevision,
} from "@/app/actions/github";
import {
  autoLinkContent,
  getSnomedSuggestion,
  type SnomedCandidate,
} from "@/app/actions/medical";
import SnomedCandidateList from "./SnomedCandidateList";
import { markSnomedRequest, useSnomedWarmup } from "./useSnomedWarmup";
import {
  SlashCommand,
  updateSlashCommandStorage,
} from "./extensions/SlashCommand";
import { CommentMark } from "./extensions/CommentMark";
import { preserveCommentMarkdown } from "./preserve-comment-markdown";
import { articleCommentMark, stripArticleCommentMarks } from "@/lib/article-comment-markdown";
import UserAutocomplete from "./UserAutocomplete";
import { reviewQualificationLabel } from "@/lib/user-profile";
import ReviewConfirmation from "./ReviewConfirmation";
import CommentsSidebar from "./comments/CommentsSidebar";
import LinkDialog, { type LinkDialogSnapshot } from "./LinkDialog";
import { MessageDialog, Modal } from "@/components/ui/Modal";
import { PublishArticleDialog } from "./PublishArticleDialog";
import type { ArticlePublicationOptions } from "@/lib/author-contribution";
import { Button } from "@/components/ui/Button";
import LinkHoverPopup from "./LinkHoverPopup";
import { HighlightMark, HighlightColor } from "./extensions/HighlightMark";
import { TextColorMark, TextColor } from "./extensions/TextColorMark";
import { Citation } from "./extensions/Citation";
import {
  ArticleInfo,
  validateArticleInfoRoundTrip,
} from "./extensions/ArticleInfo";
import {
  TreatmentDetailsMark,
  treatmentDetailsTarget,
  editorEvidenceGroups,
  validateTreatmentDetailsSource,
  validateTreatmentDetailsRoundTrip,
  type TreatmentDetailsTarget,
} from "./extensions/TreatmentDetails";
import { escapeMarkerMarkdown, markerNoteCitationGroups, type MarkerNoteFormat } from "@/lib/marker-note";
import MarkerNoteEditor, { MarkerNotePreview } from "./MarkerNoteEditor";
import InlineFormatButtons from "./InlineFormatButtons";
import KeyboardShortcutsDialog from "./KeyboardShortcutsDialog";
import { ariaShortcut, commentShortcut, linkShortcut, saveShortcut, shortcutLabel, useAppleShortcuts } from "./editor-shortcuts";
import { articleInfoKind, articleInfoMarkers, type ArticleInfoKind } from "@/lib/article-info";
import ReferencesPanel from "./ReferencesPanel";
import TermSearchDialog, { termSearchSnapshot, type TermSearchSnapshot } from "./TermSearchDialog";
import SynonymEditor from "./SynonymEditor";
import {
  articleSynonyms,
  validateArticleSynonyms,
} from "@/lib/article-synonyms";
import {
  aiAssistanceDeclaration,
  aiAssistanceLabels,
  aiAssistanceValues,
} from "@/lib/ai-assistance";
import {
  defaultMatchCase,
  mappingTarget,
  mergeTerminologySuggestions,
  overlappingMapping,
  terminologyLinks,
  terminologyMatcher,
  terminologyTarget,
} from "@/lib/terminology";
import {
  SnomedMappings,
  updateSnomedMappings,
} from "./extensions/SnomedMappings";
import {
  ArticleDiff,
  showArticleDiff,
  clearArticleDiff,
  lockArticleDiff,
} from "./extensions/ArticleDiff";
import type { ArticleComparison } from "@/lib/article-comparison";
import {
  revisionOptions,
  RevisionHistoryControls,
  revisionValue,
  useArticleRevisionHistory,
} from "./ArticleRevisionHistory";
import { explicitSnomedLinks } from "@/lib/explicit-snomed-links";
import {
  citationErrors,
  citationGroups as sourceCitationGroups,
  citationSyntax,
  numberReferences,
  validateCitationDocument,
  type ArticleReference,
} from "@/lib/citations";
import {
  ARTICLE_STATUSES,
  contributorIds,
  latestArticleReview,
  type ReviewRecord,
} from "@/lib/editorial";
import {
  canEditEditorialMetadata,
  type EditorialActor,
  editorialAssignmentFields,
  editorialCreditFields,
} from "@/lib/editorial-access";
import type { EditorialSaveRequest } from "@/lib/editorial-review";
import { editorialWorkflow, type ArticleStatus, type TransitionAction } from "@/lib/editorial-workflow";
import type { ArticlePublication } from "@/lib/article-publication";
import {
  HighlightPickerDropdown,
  TextColorPickerDropdown,
} from "./ColorPickerDropdown";
import {
  CommentThread,
  CurrentUserInfo,
  generateCommentId,
  generateReplyId,
} from "@/types/editorial";
import {
  Info,
  Loader2,
  Sparkles,
  ExternalLink,
  MessageSquare,
  Strikethrough,
  Code,
  FileInput,
  Heading2,
  Heading3,
  List,
  ListOrdered,
  Quote,
  Undo2,
  Redo2,
  Link as LinkIcon,
  Unlink,
  SlidersHorizontal,
  PanelRight,
  PanelRightClose,
  BookOpen,
  X,
  MessageSquarePlus,
  Save,
  ImagePlus,
  Check,
  Eye,
  Pencil,
  GitCompare,
  Menu,
  Printer,
  Keyboard,
} from "lucide-react";

type MarkerDialog = {
  doc: TiptapEditor["state"]["doc"];
  range: Range;
  kind: ArticleInfoKind;
  explanation: string;
  format?: MarkerNoteFormat;
  legacyTreatment?: boolean;
};

function legacyTreatmentNote(target: TreatmentDetailsTarget): MarkerDialog {
  return {
    doc: target.doc,
    range: target.range,
    kind: "treatment",
    explanation: escapeMarkerMarkdown(target.value.details) + "\n" + citationSyntax(target.value.referenceIds),
    format: "markdown",
    legacyTreatment: true,
  };
}

const ArticlePreview = lazy(() => import("./ArticlePreview"));

function getEditorMarkdown(editor: TiptapEditor): string {
  const { markdown } = editor.storage as typeof editor.storage & {
    markdown: MarkdownStorage;
  };
  return markdown.getMarkdown();
}

export function articleEditorExtensions() {
  return [
    StarterKit.configure({
      link: {
        openOnClick: false,
        protocols: ["snomed"],
        HTMLAttributes: { class: "editor-link" },
      },
    }),
    SymbolInput,
    Markdown,
    MarkdownImage,
    ...markdownTableExtensions,
    SlashCommand,
    CommentMark,
    HighlightMark,
    TextColorMark,
    Citation,
    ArticleInfo,
    TreatmentDetailsMark,
    SnomedMappings,
    ArticleDiff,
  ];
}

const articleEditorClass =
  "prose max-w-none focus:outline-none min-h-full p-4 sm:p-8 text-foreground text-base leading-relaxed break-words";
type DiffResult =
  | { count: number; reviewedAt?: string; title?: string; targetTitle?: string }
  | { message: string };
type RevisionPair = {
  request: number;
  baseline: ArticleComparison;
  target: ArticleComparison;
  workingTarget?: boolean;
};

// Historical targets have their own read-only document. Never replace the
// live editor's document, selection, undo history or browser draft.
function HistoricalArticleDiff({
  pair,
  onResult,
}: {
  pair: RevisionPair;
  onResult: (result: DiffResult) => void;
}) {
  const editor = useEditor({
    extensions: articleEditorExtensions(),
    content: pair.target.body,
    editable: false,
    immediatelyRender: false,
    editorProps: { attributes: { class: articleEditorClass } },
  });
  useLayoutEffect(() => {
    if (!editor) return;
    try {
      onResult({
        count: showArticleDiff(editor, pair.baseline.body, {
          baseline: pair.baseline.mediaRevision,
          target: pair.target.mediaRevision,
          historicalTarget: !pair.workingTarget,
        }),
        title: pair.baseline.title,
        targetTitle: pair.target.title,
        reviewedAt: pair.baseline.reviewedAt,
      });
    } catch (error) {
      onResult({
        message:
          error instanceof Error
            ? error.message
            : "Unable to render the comparison.",
      });
    }
  }, [editor, pair, onResult]);
  return (
    <>
      <EditorContent editor={editor} />
      {editor && <DiffImageGestures editor={editor} />}
    </>
  );
}

// Match Tailwind's xl breakpoint: below it the panel overlays the workspace.
const narrowWorkspace = "(width < 80rem)";
function subscribeToWorkspace(callback: () => void) {
  const query = window.matchMedia?.(narrowWorkspace);
  query?.addEventListener("change", callback);
  return () => query?.removeEventListener("change", callback);
}
function isNarrowWorkspace() {
  return window.matchMedia?.(narrowWorkspace).matches ?? false;
}
function serverWorkspace() {
  return false;
}

// Keep the blank line separating YAML and teaching text in the stored body.
// Markdown mode edits only the teaching text, starting at line one.
function rawMarkdownBody(body: string): {
  separator: string;
  text: string;
  scrollOffset?: number;
} {
  const separator = body.match(/^[ \t]*\r?\n/)?.[0] ?? "";
  return { separator, text: body.slice(separator.length) };
}

function MarkdownArticleDiff({
  pair,
  onResult,
}: {
  pair: RevisionPair;
  onResult: (result: DiffResult) => void;
}) {
  const changes = useMemo(
    () =>
      diffLines(
        rawMarkdownBody(pair.baseline.body).text,
        rawMarkdownBody(pair.target.body).text,
      ),
    [pair],
  );
  useLayoutEffect(() => {
    onResult({
      count: changes.filter((change) => change.added || change.removed).length,
      title: pair.baseline.title,
      targetTitle: pair.target.title,
      reviewedAt: pair.baseline.reviewedAt,
    });
  }, [changes, pair, onResult]);

  return (
    <div
      aria-label="Markdown comparison"
      className="flex-1 min-w-0 py-4 font-mono text-sm leading-relaxed"
    >
      {changes.map((change, index) => {
        const marker = change.added ? "+" : change.removed ? "−" : " ";
        const style = change.added
          ? "theme-highlight-emerald"
          : change.removed
            ? "theme-highlight-rose theme-text-red"
            : "";
        return (
          <div key={index} className={style}>
            {(change.value.match(/[^\n]*\n|[^\n]+$/g) ?? []).map(
              (line, lineIndex) => (
                <div key={lineIndex} className="flex px-3">
                  <span className="w-5 shrink-0 select-none text-foreground-muted">
                    {marker}
                  </span>
                  <span className="min-w-0 whitespace-pre-wrap wrap-anywhere">
                    {line.replace(/\r?\n$/, "") || " "}
                  </span>
                </div>
              ),
            )}
            {(change.added || change.removed) &&
              change.value &&
              !change.value.endsWith("\n") && (
                <div className="pl-8 text-xs text-foreground-muted">
                  No newline at end of body
                </div>
              )}
          </div>
        );
      })}
    </div>
  );
}

function initialTreatmentDetailsError(
  editor: TiptapEditor,
  body: string,
  references: unknown,
) {
  try {
    validateTreatmentDetailsSource(editor, body, references, editor.state.doc);
    return "";
  } catch (error) {
    return error instanceof Error
      ? error.message
      : "Repair treatment details in Markdown before opening the rich editor.";
  }
}

function studioSaveTime() {
  return performance.now();
}

interface EditorProps {
  initialContent: string;
  initialSha?: string | null;
  initialPublishedSha?: string | null;
  initialMediaRevision?: string | null;
  initialIsStaged?: boolean;
  publication?: ArticlePublication;
  filePath: string;
  isEditor?: boolean;
  actor?: EditorialActor;
  canOverrideStage?: boolean;
  isAuthor?: boolean;
  isReviewer?: boolean;
  isStudentReviewer?: boolean;
  currentUser?: string | CurrentUserInfo;
  showActiveAuthorWarning?: boolean;
}

export default function Editor({
  initialContent,
  initialSha = null,
  initialPublishedSha = null,
  initialMediaRevision = null,
  initialIsStaged = Boolean(initialSha),
  publication,
  filePath,
  isEditor: initialEditor = false,
  actor,
  canOverrideStage = false,
  isAuthor = false,
  isReviewer = false,
  isStudentReviewer = false,
  currentUser = "",
  showActiveAuthorWarning = false,
}: EditorProps) {
  const router = useRouter();
  const [saving, setSaving] = useState<"article" | "blocking" | null>(null);
  const isSaving = saving !== null;
  const editingLocked = saving === "blocking";
  const [slowSaving, setSlowSaving] = useState(false);
  useEffect(() => {
    if (!isSaving) return;
    const timer = setTimeout(() => setSlowSaving(true), 4000);
    return () => {
      clearTimeout(timer);
      setSlowSaving(false);
    };
  }, [isSaving]);
  const savingLabel = slowSaving ? "Still saving..." : "Saving...";
  const [mediaOpen, setMediaOpen] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState(false);
  const [isLinking, setIsLinking] = useState(false);
  const [isSuggesting, setIsSuggesting] = useState(false);
  const [snomedCandidates, setSnomedCandidates] = useState<SnomedCandidate[]>(
    [],
  );
  const [isStaged, setIsStaged] = useState(initialIsStaged);
  const [bodySnapshot, setBodySnapshot] = useState<{
    body: string;
    editorMarkdown: string;
  } | null>(null);
  const [rawMarkdown, setRawMarkdown] = useState<ReturnType<
    typeof rawMarkdownBody
  > | null>(null);
  const changeRawMarkdown = useCallback((text: string) => {
    setRawMarkdown((previous) =>
      previous === null ? null : { ...previous, text },
    );
  }, []);
  const rawMode = rawMarkdown !== null;
  const [advancedMarkdown, setAdvancedMarkdown] = useState(false);
  const [metadataDraft, setMetadataDraft] = useState<string | null>(null);
  const [metadataError, setMetadataError] = useState("");
  const hasMetadataDraft = metadataDraft !== null;
  const [previewMode, setPreviewMode] = useState(false);
  const [diffMode, setDiffMode] = useState(false);
  const [diffMarkdown, setDiffMarkdown] = useState(false);
  const [diffBase, setDiffBase] = useState("published");
  const [diffTarget, setDiffTarget] = useState("working");
  const [diffResult, setDiffResult] = useState<DiffResult | null>(null);
  const [revisionPair, setRevisionPair] = useState<RevisionPair | null>(null);
  const diffRequest = useRef(0);
  const diffCache = useRef<
    Partial<
      Record<
        string,
        { key: string; promise: Promise<ArticleComparison | null> }
      >
    >
  >({});
  const revisionHistory = useArticleRevisionHistory(filePath);
  const onHistoricalDiffResult = useCallback(
    (result: DiffResult) => {
      if (revisionPair?.request === diffRequest.current) setDiffResult(result);
    },
    [revisionPair],
  );
  const richMode = !rawMode && !previewMode && !diffMode;
  const [overrideStatus, setOverrideStatus] = useState<ArticleStatus | "">("");

  // Normalize currentUser into CurrentUserInfo object
  const normalizedUser: CurrentUserInfo = useMemo(() => {
    if (typeof currentUser === "object" && currentUser !== null) {
      return {
        id: currentUser.id || "usr_anon",
        name: currentUser.name || currentUser.username || "Anonymous",
        username: currentUser.username?.toLowerCase() || "anonymous",
        avatar: currentUser.avatar || "",
        role: currentUser.role || (initialEditor ? "editor" : "author"),
      };
    }
    const username = (currentUser as string)?.toLowerCase() || "anonymous";
    return {
      id: currentUser || "usr_anon",
      name: username,
      username: username,
      avatar: "",
      role: initialEditor ? "editor" : "author",
    };
  }, [currentUser, initialEditor]);

  // Parse containers outside TipTap; malformed storage must never enter the editor.
  const [initialDocument] = useState(() =>
    parseArticleDocument(initialContent),
  );
  const [publishedSha] = useState(initialPublishedSha);
  const [publicationOverride, setPublicationOverride] = useState<boolean | null>(null);
  const initialBody = stripArticleTitle(
    initialDocument.content,
    initialDocument.data.title,
  );

  // Frontmatter state
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [frontmatter, setFrontmatter] = useState<Record<string, any>>(
    () => initialDocument.data,
  );
  const [
    {
      source: savedContent,
      document: savedDocument,
      sha: savedSha,
      mediaRevision: savedMediaRevision,
    },
    setSaved,
  ] = useState({
    source: initialContent,
    document: initialDocument,
    sha: initialSha,
    mediaRevision: initialMediaRevision ?? undefined,
  });

  function acceptSavedArticle(
    source: string,
    sha: string | null,
    mediaRevision?: string,
    submittedMetadata?: typeof frontmatter,
  ) {
    const document = parseArticleDocument(source);
    setSaved({ source, document, sha, mediaRevision });
    setFrontmatter((current) => {
      if (!submittedMetadata || current === submittedMetadata) return document.data;

      // Keep edits made after Save alongside the server's canonical metadata.
      const next = { ...document.data };
      const keys = new Set([...Object.keys(submittedMetadata), ...Object.keys(current)]);
      for (const key of keys) {
        if (
          current[key] === submittedMetadata[key] ||
          JSON.stringify(current[key]) === JSON.stringify(submittedMetadata[key])
        ) continue;
        if (Object.hasOwn(current, key)) next[key] = current[key];
        else delete next[key];
      }
      return next;
    });
    return document;
  }

  const [selectedContributors, setSelectedContributors] = useState<
    Record<string, string>
  >({});
  const contributorLabel = (id: string) =>
    selectedContributors[id] ||
    frontmatter.contributor_names?.[id] ||
    "Contributor";
  const contributorPicker = {
    labels: { ...frontmatter.contributor_names, ...selectedContributors },
    onSelect: (id: string, name: string) =>
      setSelectedContributors((labels) => ({ ...labels, [id]: name })),
  };

  const fromPublished = Boolean(savedSha && !isStaged);
  const isEditor = actor ? canEditEditorialMetadata(savedDocument.data, actor) : initialEditor;
  const workflow = editorialWorkflow(savedDocument.data, actor ?? {
    userId: normalizedUser.id,
    roles: [
      ...(isAuthor ? ["author"] : []),
      ...(isReviewer ? ["reviewer"] : []),
      ...(isStudentReviewer ? ["student_reviewer"] : []),
      ...(canOverrideStage ? ["editor_in_chief"] : []),
    ],
  }, { editor: isEditor, saved: Boolean(savedSha && isStaged), fromPublished });
  const canEditContent = workflow.editDraft || workflow.editPitch;
  const canManageFolders = canEditContent || workflow.manageAssignments;
  const canEditBody = workflow.editDraft && !editingLocked && !diffMode;
  useSnomedWarmup(workflow.editDraft && !previewMode && !diffMode);
  const editorialSections = editorialFolderValues(
    frontmatter.editorial_section,
  );
  const standaloneDivisions = editorialFolderValues(
    frontmatter.editorial_division,
  ).filter(
    (division) =>
      !editorialSections.some(
        (section) =>
          editorialSectionDivisions.get(section)?.toLowerCase() ===
          division.toLowerCase(),
      ),
  );

  // Comments state initialized from frontmatter
  const [comments, setComments] = useState<CommentThread[]>(() =>
    Array.isArray(initialDocument.data.comments)
      ? initialDocument.data.comments
      : [],
  );

  // Active / Selected comment in sidebar
  const [activeCommentId, setActiveCommentId] = useState<string | null>(null);

  // Pending new comment on selection
  const [pendingComment, setPendingComment] = useState<{
    highlightedText: string;
  } | null>(null);
  const pendingCommentRange = useRef<Range | null>(null);

  // Sidebar controls
  const [sidebarTab, setSidebarTab] = useState<
    "metadata" | "comments" | "references"
  >("metadata");
  const [citationGroups, setCitationGroups] = useState<string[][]>([]);
  const citationRange = useRef<{ from: number; to: number } | null>(null);
  const [editingCitationIds, setEditingCitationIds] = useState<string[] | null>(
    null,
  );
  const [infoDialog, setInfoDialog] = useState<MarkerDialog | null>(null);
  const [markerError, setMarkerError] = useState("");
  const [referenceFocusRequest, setReferenceFocusRequest] = useState(0);
  const referenceIdInput = useRef<HTMLInputElement>(null);
  const [termSearchOpen, setTermSearchOpen] = useState(false);
  const termPosition = useRef<number | null>(null);
  const [saveError, setSaveError] = useState("");
  const [commentSaveRetry, setCommentSaveRetry] = useState<string | null>(null);
  const saveInFlight = useRef(false);
  const [saveConflict, setSaveConflict] = useState<
    "article_changed" | "publication_changed" | null
  >(null);
  const comparisonOptions = [
    ["published", "Last published"] as const,
    ["reviewed", "Last reviewed"] as const,
    ["saved", saveConflict ? "Last saved in this tab" : "Last saved"] as const,
    ...(saveConflict ? [["latest", "Latest saved article"]] as const : []),
    ...(revisionHistory.revisions.length ? [{ label: "Published versions", options: revisionOptions(revisionHistory.revisions) }] : []),
  ];
  const [importOpen, setImportOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const appleShortcuts = useAppleShortcuts();
  const [articleActionsOpen, setArticleActionsOpen] = useState(false);
  const [printDocument, setPrintDocument] = useState<ArticleDocument | null>(null);
  const finishPrinting = useCallback((error?: string) => {
    setPrintDocument(null);
    if (error) setSaveError(error);
  }, [setPrintDocument, setSaveError]);
  const articleActionsRef = useRef<HTMLDivElement>(null);
  const articleActionsTrigger = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!articleActionsOpen) return;
    function dismissOutside(event: PointerEvent) {
      if (event.target instanceof Node && !articleActionsRef.current?.contains(event.target))
        setArticleActionsOpen(false);
    }
    document.addEventListener("pointerdown", dismissOutside);
    return () => document.removeEventListener("pointerdown", dismissOutside);
  }, [articleActionsOpen]);

  const isNarrow = useSyncExternalStore(
    subscribeToWorkspace,
    isNarrowWorkspace,
    serverWorkspace,
  );
  const [desktopSidebarOpen, setDesktopSidebarOpen] = useState(true);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const showSidebarToggle = !previewMode && !diffMode && !advancedMarkdown;
  const isSidebarOpen =
    showSidebarToggle && (isNarrow ? mobileSidebarOpen : desktopSidebarOpen);
  const setIsSidebarOpen = isNarrow
    ? setMobileSidebarOpen
    : setDesktopSidebarOpen;
  const isOverlayOpen = isNarrow && isSidebarOpen;
  const sidebarRef = useRef<HTMLElement>(null);
  const sidebarToggleRef = useRef<HTMLButtonElement>(null);
  const sidebarCloseRef = useRef<HTMLButtonElement>(null);

  const closeSidebar = () => {
    setIsSidebarOpen(false);
    requestAnimationFrame(() =>
      sidebarToggleRef.current?.focus({ preventScroll: true }),
    );
  };

  useLayoutEffect(() => {
    if (
      isOverlayOpen &&
      !sidebarRef.current?.contains(document.activeElement)
    ) {
      sidebarCloseRef.current?.focus({ preventScroll: true });
    }
  }, [isOverlayOpen]);
  useLayoutEffect(() => {
    if (referenceFocusRequest) referenceIdInput.current?.focus();
  }, [referenceFocusRequest]);

  const [messageDialog, setMessageDialog] = useState<{
    title: string;
    message: string;
    closeEditor?: boolean;
  } | null>(null);
  const [rejectConfirmation, setRejectConfirmation] = useState(false);

  const [linkDialog, setLinkDialog] = useState<{
    inline?: { initialUrl: string; selectedText?: string; pos?: number };
    mapping?: { phrase: string; adding: boolean; matchCase?: boolean };
  } | null>(null);
  const searchSnapshotRef = useRef<TermSearchSnapshot | null>(null);
  const dialogSnapshotRef = useRef<LinkDialogSnapshot | null>(null);
  type ReloadState = {
    version: 1;
    sha: string | null;
    pitchSource?: string;
    sidebar?: { tab: typeof sidebarTab; open: boolean };
    draft: { key: string; value: string } | null;
    rich: {
      body: string;
      doc: unknown;
      selection: unknown;
      marks: unknown[] | null;
      history: ReturnType<typeof captureRichHistory>;
    };
    raw?: { state: unknown; scrollTop: number; focused: boolean };
    scrollTop: number;
    focused: boolean;
    advanced: boolean;
    preview: boolean;
    search: TermSearchSnapshot | null;
    term: number | null;
    link: typeof linkDialog;
    dialog: LinkDialogSnapshot | null;
  };
  const [resumed, setResumed] = useState<ReloadState | null>(null);
  const [resumeFailed, setResumeFailed] = useState(false);
  const [resumeWarning, setResumeWarning] = useState("");
  const resumeChecked = useRef(false);
  const [resumeRaw, setResumeRaw] = useState<ReloadState["raw"]>();
  const reloadKey = currentUser && normalizedUser.id !== "usr_anon"
    ? `thaioml.studio.resume.${encodeURIComponent(normalizedUser.id)}.${encodeURIComponent(filePath)}`
    : null;
  function closeLinkDialog() {
    setResumed(null);
    setLinkDialog(null);
  }
  const mappingDialog = linkDialog?.mapping;

  // Container ref for click-to-focus and scroll synchronization
  const editorContainerRef = useRef<HTMLDivElement>(null);
  const editorScrollRef = useRef<HTMLDivElement>(null);
  const markdownViewRef = useRef<MarkdownEditorView | null>(null);

  const onMarkdownViewChange = useCallback(
    (view: MarkdownEditorView | null) => {
      markdownViewRef.current = view;
    },
    [],
  );
  const pendingRichScroll = useRef<{ source: string; offset: number } | null>(
    null,
  );

  const openTermSearch = useCallback(
    (editor: TiptapEditor, range: Range) => {
      if (!editor.isEditable || !editor.chain().deleteRange(range).run())
        return;
      termPosition.current = range.from;
      setTermSearchOpen(true);
    },
    [setTermSearchOpen],
  );
  const openReferenceForm = useCallback(
    (editor: TiptapEditor, range: Range) => {
      if (!editor.isEditable || !editor.chain().deleteRange(range).run())
        return;
      citationRange.current = { from: range.from, to: range.from };
      setEditingCitationIds(null);
      setSidebarTab("references");
      if (isNarrowWorkspace()) setMobileSidebarOpen(true);
      else setDesktopSidebarOpen(true);
      setReferenceFocusRequest((count) => count + 1);
    },
    [
      setEditingCitationIds,
      setSidebarTab,
      setMobileSidebarOpen,
      setDesktopSidebarOpen,
      setReferenceFocusRequest,
    ],
  );

  const editor = useEditor(
    {
      extensions: articleEditorExtensions(),
      content: initialBody,
      coreExtensionOptions: { tabindex: { value: "0" } },
      editorProps: {
        attributes: {
          class: articleEditorClass,
        },
      },
      editable: canEditBody,
      immediatelyRender: false,
      onUpdate: ({ editor }) =>
        setCitationGroups(editorEvidenceGroups(editor.state.doc)),
      onSelectionUpdate: ({ editor }) => {
        if (editor.isFocused) {
          citationRange.current = {
            from: editor.state.selection.from,
            to: editor.state.selection.to,
          };
          setEditingCitationIds(null);
        }
      },
      onTransaction: ({ transaction }) => {
        const commentRange = pendingCommentRange.current;
        if (commentRange && transaction.docChanged) {
          const from = transaction.mapping.map(commentRange.from, 1);
          const to = transaction.mapping.map(commentRange.to, -1);
          pendingCommentRange.current = from < to ? { from, to } : null;
        }
        if (termPosition.current !== null && transaction.docChanged) {
          termPosition.current = transaction.mapping.map(termPosition.current);
        }
        if (citationRange.current && transaction.docChanged) {
          citationRange.current = {
            from: transaction.mapping.map(citationRange.current.from),
            to: transaction.mapping.map(citationRange.current.to),
          };
        }
      },
    },
    [initialBody],
  );
  const canInsertMarker = useEditorState({
    editor,
    selector: ({ editor }) => {
      if (!editor) return false;
      const { empty, $to } = editor.state.selection;
      const index = $to.index();
      if ($to.parent.type.name === "heading" || !$to.parent.canReplaceWith(index, index, editor.schema.nodes.articleInfo)) return false;
      if (!empty) return !editor.isActive("link") && !editor.isActive("code");
      const marksAfter = $to.nodeAfter?.marks ?? [];
      return !$to.nodeBefore?.marks.some(mark =>
        (mark.type.name === "link" || mark.type.name === "code") && mark.isInSet(marksAfter),
      );
    },
  });

  useLayoutEffect(() => {
    const scroller = editorScrollRef.current;
    if (!scroller || !editor) return;
    if (rawMode) scroller.scrollTop = 0;
    else if (pendingRichScroll.current) {
      const { source, offset } = pendingRichScroll.current;
      pendingRichScroll.current = null;
      restoreRichScroll(editor, scroller, source, offset);
    }
  }, [editor, rawMode]);

  useLayoutEffect(() => {
    if (!editor) return;
    updateSlashCommandStorage(editor, {
      references: frontmatter.references,
      onTerm: openTermSearch,
      onReference: openReferenceForm,
    });
  }, [editor, frontmatter.references, openTermSearch, openReferenceForm]);

  const matcher = useMemo(
    () =>
      terminologyMatcher(
        frontmatter.snomed_links,
        frontmatter.snomed_id ?? frontmatter.id,
      ),
    [frontmatter.snomed_links, frontmatter.snomed_id, frontmatter.id],
  );
  useLayoutEffect(() => {
    if (editor) updateSnomedMappings(editor, matcher);
  }, [editor, matcher]);

  // ProseMirror replaces the document on edits. Selection and save status
  // updates can reuse its Markdown without serializing the whole article.
  const editorDoc = editor?.state.doc;
  const editorMarkdown = useMemo((): string => {
    return editorDoc ? getEditorMarkdown(editor) : "";
  }, [editor, editorDoc]);

  // Capture the initial document when TipTap supplies a new editor instance.
  // Its create event is asynchronous; an immediate save must still preserve
  // the original Markdown. React retries this render with the new snapshot.
  const [initializedEditor, setInitializedEditor] =
    useState<typeof editor>(null);
  if (editor && editor !== initializedEditor) {
    setInitializedEditor(editor);
    setBodySnapshot({ body: initialBody, editorMarkdown });
    setCitationGroups(editorEvidenceGroups(editor.state.doc));
    const treatmentError = initialTreatmentDetailsError(
      editor,
      initialBody,
      initialDocument.data.references,
    );
    if (treatmentError) {
      setRawMarkdown(rawMarkdownBody(initialBody));
      setSaveError(treatmentError);
    }
  }

  useEffect(() => {
    editor?.setEditable(canEditBody && richMode, false);
  }, [editor, canEditBody, richMode]);

  useEffect(() => {
    if (!editor || !richMode || infoDialog) return;
    const dom = editor.view.dom;
    const click = (event: MouseEvent) => {
      const marker =
        event.target instanceof Element
          ? event.target.closest("button.article-treatment-marker")
          : null;
      if (!marker || !dom.contains(marker) || event.button !== 0) return;
      // The widget sits just after the occurrence. Resolve the preceding
      // character, including when another treatment mark starts at this point.
      const to = editor.view.posAtDOM(marker, 0);
      if (to < 1) return;
      const target = treatmentDetailsTarget(editor, { from: to - 1, to });
      if (!target?.existing) return;
      event.preventDefault();
      setMarkerError("");
      setInfoDialog(legacyTreatmentNote(target));
    };
    dom.addEventListener("click", click);
    return () => dom.removeEventListener("click", click);
  }, [editor, richMode, infoDialog]);

  useEffect(() => {
    if (!editor || !canEditBody || !richMode || infoDialog) return;
    const dom = editor.view.dom;
    const treatmentElement = (event: Event) =>
      event.target instanceof Element
        ? event.target.closest(
            "span[data-treatment-details][data-treatment-refs]",
          )
        : null;
    function open(element: Element) {
      if (!editor!.isEditable || !dom.contains(element)) return false;
      const from = editor!.view.posAtDOM(element, 0);
      const to = editor!.view.posAtDOM(element, element.childNodes.length);
      const target = treatmentDetailsTarget(editor!, { from, to });
      if (!target?.existing) return false;
      setMarkerError("");
      setInfoDialog(legacyTreatmentNote(target));
      return true;
    }
    function doubleClick(event: MouseEvent) {
      const element = treatmentElement(event);
      if (element && event.button === 0 && open(element))
        event.preventDefault();
    }
    type Tap = { element: Element; x: number; y: number; time: number };
    let down: (Tap & { id: number }) | null = null;
    let lastTap: Tap | null = null;
    const closeEnough = (tap: Tap, event: PointerEvent) =>
      Math.hypot(tap.x - event.clientX, tap.y - event.clientY) <= 24;
    function pointerDown(event: PointerEvent) {
      const element = treatmentElement(event);
      if (event.pointerType !== "touch" || !event.isPrimary || !element) {
        down = lastTap = null;
        return;
      }
      down = {
        element,
        id: event.pointerId,
        x: event.clientX,
        y: event.clientY,
        time: event.timeStamp,
      };
    }
    function pointerUp(event: PointerEvent) {
      const start = down;
      down = null;
      if (
        !start ||
        start.id !== event.pointerId ||
        treatmentElement(event) !== start.element ||
        !closeEnough(start, event) ||
        event.timeStamp - start.time > 350
      ) {
        lastTap = null;
        return;
      }
      if (
        lastTap?.element === start.element &&
        event.timeStamp - lastTap.time <= 350 &&
        closeEnough(lastTap, event)
      ) {
        lastTap = null;
        if (open(start.element)) event.preventDefault();
      } else
        lastTap = {
          element: start.element,
          x: event.clientX,
          y: event.clientY,
          time: event.timeStamp,
        };
    }
    function cancelTap() {
      down = lastTap = null;
    }
    dom.addEventListener("dblclick", doubleClick);
    dom.addEventListener("pointerdown", pointerDown);
    dom.addEventListener("pointerup", pointerUp);
    dom.addEventListener("pointercancel", cancelTap);
    return () => {
      dom.removeEventListener("dblclick", doubleClick);
      dom.removeEventListener("pointerdown", pointerDown);
      dom.removeEventListener("pointerup", pointerUp);
      dom.removeEventListener("pointercancel", cancelTap);
    };
  }, [editor, canEditBody, richMode, infoDialog]);

  // Count open comments
  const openCommentsCount = useMemo(
    () => comments.filter((c) => c.status === "open").length,
    [comments],
  );

  // Open inline marker controls and synchronize the active comment highlight.
  useEffect(() => {
    const container = editorContainerRef.current;
    if (!container || !editor || !richMode) return;

    const handleClick = (e: Event) => {
      if (!(e.target instanceof Element)) return;
      const target = e.target;
      const infoEl = target.closest("[data-article-info][data-info-text]");
      if (infoEl && editor.view.dom.contains(infoEl)) {
        const from = editor.view.posAtDOM(infoEl, 0);
        const doc = editor.state.doc;
        const node = doc.nodeAt(from);
        if (node?.type.name !== "articleInfo") return;
        const kind = articleInfoKind(node.attrs.kind);
        if (!kind) return;
        e.preventDefault();
        setMarkerError("");
        setInfoDialog({
          doc,
          range: { from, to: from + node.nodeSize },
          kind,
          explanation: node.attrs.explanation,
          format: node.attrs.format ?? undefined,
        });
        return;
      }
      const citationEl = target.closest("[data-citation-ids]");
      if (citationEl) {
        const pos = editor.view.posAtDOM(citationEl, 0);
        if (pos < 0) return;
        const node = editor.state.doc.nodeAt(pos);
        if (node?.type.name === "citation") {
          citationRange.current = { from: pos, to: pos + node.nodeSize };
          setEditingCitationIds(node.attrs.ids);
          setSidebarTab("references");
          setIsSidebarOpen(true);
          return;
        }
      }
      const markEl = target.closest("mark[data-comment-id]");
      if (markEl) {
        const commentId = markEl.getAttribute("data-comment-id");
        if (commentId) {
          setActiveCommentId(commentId);
          setSidebarTab("comments");
          setIsSidebarOpen(true);
        }
      }
    };

    container.addEventListener("click", handleClick);
    const handleMarkerKey = (event: KeyboardEvent) => {
      if (
        (event.key === "Enter" || event.key === " ") &&
        event.target instanceof Element &&
        event.target.matches(
          "[data-citation-ids], [data-article-info][data-info-text]",
        )
      ) {
        event.preventDefault();
        event.stopPropagation();
        handleClick(event);
      }
    };
    container.addEventListener("keydown", handleMarkerKey, true);
    return () => {
      container.removeEventListener("click", handleClick);
      container.removeEventListener("keydown", handleMarkerKey, true);
    };
  }, [editor, setIsSidebarOpen, frontmatter.review_status, richMode]);

  const commentsBusy = isSaving || Boolean(saveConflict || commentSaveRetry);
  const canCommentOnSelection = richMode && workflow.canAnnotate && !commentsBusy && !pendingComment;

  // Trigger creating a comment from current selection
  const handleTriggerAddComment = useCallback(() => {
    if (!editor || commentsBusy || !richMode || !workflow.canAnnotate) return;
    const { from, to } = editor.state.selection;
    const selectedText = editor.state.doc.textBetween(from, to, " ");
    if (!selectedText.trim()) {
      setMessageDialog({
        title: "Select text",
        message: "Please select text in the article first to add a comment.",
      });
      return;
    }

    pendingCommentRange.current = { from, to };
    setPendingComment({ highlightedText: selectedText });
    setSidebarTab("comments");
    setIsSidebarOpen(true);
  }, [editor, commentsBusy, richMode, setIsSidebarOpen, workflow.canAnnotate]);

  // Preserve the exact saved body when the editor has not changed it. The
  // Markdown serializer cannot round-trip every supported article construct.
  const richBodyChanged =
    bodySnapshot !== null && editorMarkdown !== bodySnapshot.editorMarkdown;
  const richBody = useMemo(
    () =>
      bodySnapshot && richBodyChanged
        ? preserveCommentMarkdown(
            bodySnapshot.body,
            bodySnapshot.editorMarkdown,
            editorMarkdown,
          )
        : (bodySnapshot?.body ?? initialBody),
    [bodySnapshot, richBodyChanged, editorMarkdown, initialBody],
  );
  const body =
    rawMarkdown === null ? richBody : rawMarkdown.separator + rawMarkdown.text;
  const hasUnsavedBodyOrComments =
    body !==
      stripArticleTitle(savedDocument.content, savedDocument.data.title) ||
    JSON.stringify(comments) !==
      JSON.stringify(savedDocument.data.comments ?? []);
  const hasUnsavedChanges =
    hasUnsavedBodyOrComments ||
    JSON.stringify(frontmatter) !== JSON.stringify(savedDocument.data);
  const showSaved = saveSuccess && !hasUnsavedChanges && !hasMetadataDraft;
  const panelCitationGroups = useMemo(() => {
    if (rawMarkdown === null || !isSidebarOpen || sidebarTab !== "references")
      return citationGroups;
    try {
      return sourceCitationGroups(rawMarkdown.text);
    } catch {
      // A partially typed treatment marker may be temporarily invalid.
      return citationGroups;
    }
  }, [rawMarkdown, citationGroups, isSidebarOpen, sidebarTab]);
  const metadataSource = useMemo(
    () => (advancedMarkdown ? editableFrontmatter(frontmatter, isEditor) : ""),
    [advancedMarkdown, frontmatter, isEditor],
  );
  useEffect(() => {
    if (!saveSuccess) return;
    const timer = setTimeout(() => setSaveSuccess(false), 3000);
    return () => clearTimeout(timer);
  }, [saveSuccess]);
  const browserDrafts = useBrowserDrafts(
    currentUser && normalizedUser.id !== "usr_anon" ? normalizedUser.id : null,
    filePath,
    savedSha,
    body,
    frontmatter,
    comments,
    Boolean(editor) && hasUnsavedChanges && savedDocument.data.review_status !== "published",
  );

  const recoverReload = useEffectEvent(() => {
    if (!editor || !reloadKey || resumeChecked.current) return;
    resumeChecked.current = true;
    try {
      const value = sessionStorage.getItem(reloadKey);
      if (!value) return;
      sessionStorage.removeItem(reloadKey);
      const saved: ReloadState = JSON.parse(value);
      if (saved.version !== 1 || saved.sha !== savedSha || !canEditContent ||
          (!savedSha && (!workflow.editPitch || saved.pitchSource !== savedContent))) {
        if (saved.draft) setResumeWarning("Studio reopened the saved article. Check Browser drafts for your unsaved edits.");
        return;
      }
      if (!saved.rich || typeof saved.rich.body !== "string" || !Number.isFinite(saved.scrollTop)) {
        throw new Error("Invalid editor session");
      }
      const draft = saved.draft && browserDrafts.drafts.find(entry =>
        entry.key === saved.draft?.key && entry.value === saved.draft.value && entry.baseSha === savedSha);
      if (saved.draft && !draft) throw new Error("The browser draft changed");
      if (draft && !restoreBrowserDraft(draft, Boolean(saved.raw), saved.raw ? saved.rich.body : undefined)) {
        throw new Error("The browser draft could not be restored");
      }

      if (saved.sidebar && ["metadata", "comments", "references"].includes(saved.sidebar.tab)) {
        setSidebarTab(saved.sidebar.tab);
        setIsSidebarOpen(Boolean(saved.sidebar.open));
      }
      if (saved.raw) {
        setResumeRaw(saved.raw);
        if (!draft) setRawMarkdown(rawMarkdownBody(body));
      }
      setAdvancedMarkdown(Boolean(saved.raw && saved.advanced));
      setPreviewMode(Boolean(saved.preview));
      let matches = false;
      try {
        matches = editor.state.doc.eq(editor.schema.nodeFromJSON(saved.rich.doc));
        if (!matches) throw new Error("The editor document changed");
        editor.view.updateState(restoreRichHistory(editor.state, saved.rich.history));
        updateSnomedMappings(editor, matcher);
      } catch {
        setResumeWarning("Studio reopened your article. Some undo and redo history could not be restored.");
      }
      if (matches) {
        try {
          editor.view.dispatch(editor.state.tr
            .setSelection(Selection.fromJSON(editor.state.doc, saved.rich.selection))
            .setStoredMarks(saved.rich.marks?.map(mark => editor.schema.markFromJSON(mark)) ?? null));
          const position = saved.term ?? saved.link?.inline?.pos;
          if (position !== undefined && (!Number.isInteger(position) || position < 0 || position > editor.state.doc.content.size)) {
            throw new Error("The search position changed");
          }
          if (saved.link || saved.term !== null) {
            const search = termSearchSnapshot.nullable().safeParse(saved.search);
            if (!search.success) throw new Error("Invalid terminology search");
            setResumed({ ...saved, search: search.data });
            setLinkDialog(saved.link);
            termPosition.current = saved.term;
            setTermSearchOpen(saved.term !== null);
          }
        } catch {
          setResumeWarning("Studio reopened your article. The cursor or search could not be restored.");
        }
      }
      requestAnimationFrame(() => {
        if (editor.isDestroyed) return;
        if (!saved.raw && saved.focused && !saved.search && !saved.preview) {
          editor.view.dom.focus({ preventScroll: true });
        }
        if (editorScrollRef.current) editorScrollRef.current.scrollTop = saved.scrollTop;
      });
    } catch {
      setResumeWarning("Studio could not resume editing automatically. Check Browser drafts for your unsaved edits.");
    }
  });

  useLayoutEffect(() => {
    let active = true;
    queueMicrotask(() => {
      if (active) recoverReload();
    });
    return () => { active = false; };
  }, [editor, reloadKey]);

  function prepareResume() {
    if (!editor || !reloadKey || !canEditContent || (!savedSha && !workflow.editPitch) || editor.view.composing) return false;
    const view = markdownViewRef.current;
    if (view?.composing || (rawMode && !view)) return false;
    if ((termSearchOpen || linkDialog) && !searchSnapshotRef.current) return false;
    const draft = hasUnsavedChanges ? browserDrafts.verifiedDraft() : null;
    if (hasUnsavedChanges && !draft) return false;

    try {
      // Detect live edits that React has yet to back up.
      if (view ? view.state.doc.toString() !== rawMarkdown?.text : getEditorMarkdown(editor) !== editorMarkdown) return false;
      const snapshot: ReloadState = {
        version: 1,
        sha: savedSha,
        // A new pitch has no Git revision. Match the complete generated template.
        pitchSource: savedSha ? undefined : savedContent,
        sidebar: { tab: sidebarTab, open: isNarrow ? mobileSidebarOpen : desktopSidebarOpen },
        draft,
        rich: {
          body: richBody,
          doc: editor.state.doc.toJSON(),
          selection: editor.state.selection.toJSON(),
          marks: editor.state.storedMarks?.map(mark => mark.toJSON()) ?? null,
          history: captureRichHistory(editor.state),
        },
        raw: view ? { state: view.state.toJSON({ history: historyField }), scrollTop: view.scrollDOM.scrollTop, focused: view.hasFocus } : undefined,
        scrollTop: editorScrollRef.current?.scrollTop ?? 0,
        focused: editor.isFocused,
        advanced: advancedMarkdown,
        preview: previewMode,
        search: searchSnapshotRef.current,
        term: termSearchOpen ? termPosition.current : null,
        link: linkDialog,
        dialog: dialogSnapshotRef.current,
      };
      sessionStorage.setItem(reloadKey, JSON.stringify(snapshot));
      return true;
    } catch {
      return false;
    }
  }

  const saveFromShortcut = useEffectEvent(() => {
    void handleSave();
  });

  useEffect(() => {
    if (!editor) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (
        event.defaultPrevented ||
        event.isComposing ||
        !(event.ctrlKey || event.metaKey) ||
        event.altKey ||
        event.shiftKey ||
        event.key.toUpperCase() !== saveShortcut
      ) return;

      event.preventDefault();
      if (!event.repeat) saveFromShortcut();
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [editor]);

  if (!editor)
    return (
      <p role="status" className="p-4 text-sm text-foreground-muted">
        Loading article editor…
      </p>
    );

  function applyWorkingDocument({ data, content }: ArticleDocument, restoreRaw = rawMode, hiddenRichBody?: string, sameRevision = false) {
    if (!editor) throw new Error("The article editor is still loading.");
    // Imported and recovered edits use the current saved editorial state.
    const retainedFields = [
      "review_history",
      "reviewer_qualifications",
      "student_reviewers",
      "reviewers",
      "last_medical_review",
      "contributor_names",
      "media_inventory",
      "review_status",
    ];
    for (const key of retainedFields) {
      if (Object.hasOwn(savedDocument.data, key))
        data[key] = savedDocument.data[key];
      else delete data[key];
    }
    // Same-revision backups can include pending editorial changes.
    for (const key of [...editorialAssignmentFields, ...editorialCreditFields]) {
      if (sameRevision && isEditor && (key !== "authors" || workflow.creditAuthors)) continue;
      if (sameRevision && JSON.stringify(data[key]) !== JSON.stringify(savedDocument.data[key])) {
        throw new Error("Permissions changed for this browser draft.");
      }
      if (Object.hasOwn(savedDocument.data, key)) data[key] = savedDocument.data[key];
      else delete data[key];
    }
    const restoredBody = stripArticleTitle(content, data.title);
    if (!restoreRaw || hiddenRichBody === undefined) validateTreatmentDetailsSource(editor, restoredBody, data.references);
    if (restoreRaw) {
      setRawMarkdown(rawMarkdownBody(restoredBody));
    }
    if (!restoreRaw || hiddenRichBody !== undefined) {
      const rich = hiddenRichBody ?? restoredBody;
      editor.commands.setContent(rich);
      setBodySnapshot({
        body: rich,
        editorMarkdown: getEditorMarkdown(editor),
      });
      setCitationGroups(editorEvidenceGroups(editor.state.doc));
    }
    setFrontmatter(data);
    setComments(Array.isArray(data.comments) ? data.comments : []);
    handleCancelPendingComment();
    setActiveCommentId(null);
    citationRange.current = null;
    setEditingCitationIds(null);
    setInfoDialog(null);
    setSaveSuccess(false);
    setSaveError("");
  }

  function restoreBrowserDraft(draft: BrowserDraft, restoreRaw = rawMode, hiddenRichBody?: string) {
    if (
      isSaving ||
      isLinking ||
      isSuggesting ||
      diffMode ||
      hasUnsavedChanges ||
      hasMetadataDraft ||
      !editor ||
      (!workflow.editDraft && !workflow.canReply && !workflow.editPitch)
    )
      return;
    try {
      const { data } = parseArticleDocument(draft.metadata);
      if (!workflow.editDraft && (!workflow.editPitch || draft.body !== body) &&
        (JSON.stringify({ ...data, comments: undefined }) !== JSON.stringify({ ...savedDocument.data, comments: undefined }) ||
          (!workflow.canAnnotate && draft.body !== body) ||
          stripArticleCommentMarks(draft.body) !== stripArticleCommentMarks(body))) {
        throw new Error("The saved article is read-only.");
      }
      applyWorkingDocument({ data, content: draft.body }, restoreRaw, hiddenRichBody, Boolean(savedSha && draft.baseSha === savedSha));
      browserDrafts.markRestored(draft);
      return true;
    } catch {
      setSaveError(
        "Studio could not restore this browser draft. Open its Markdown to copy your edits.",
      );
    }
  }

  const canImportMarkdown =
    workflow.editDraft &&
    !isSaving &&
    !isLinking &&
    !isSuggesting &&
    !diffMode &&
    !previewMode &&
    !hasUnsavedChanges &&
    !hasMetadataDraft &&
    !pendingComment &&
    !linkDialog &&
    !termSearchOpen &&
    !infoDialog;

  function importMarkdown({ data, content }: ArticleDocument) {
    if (!canImportMarkdown)
      throw new Error("Finish or save your open edits before importing.");
    applyWorkingDocument({ data, content });
  }

  const automaticLinks = terminologyLinks(frontmatter.snomed_links);
  const openMappingCorrection = (phrase: string) =>
    setLinkDialog({
      mapping: {
        phrase,
        adding: false,
        matchCase: terminologyTarget(automaticLinks[phrase]).matchCase,
      },
    });
  const updateLinkMapping = (update: { phrase?: string; matchCase?: boolean }) =>
    setLinkDialog((previous) =>
      previous?.mapping
        ? { ...previous, mapping: { ...previous.mapping, ...update } }
        : previous,
    );
  const removeMapping = (phrase: string) => {
    if (!canEditBody || isLinking) return;
    setFrontmatter((previous) => {
      const links = terminologyLinks(previous.snomed_links);
      delete links[phrase];
      const next = { ...previous };
      if (Object.keys(links).length) next.snomed_links = links;
      else delete next.snomed_links;
      return next;
    });
  };
  const matchCase =
    mappingDialog?.matchCase ?? defaultMatchCase(mappingDialog?.phrase ?? "");
  const mappingPhrase = mappingDialog?.adding
    ? mappingDialog.phrase.trim()
    : mappingDialog?.phrase;
  const mappingExists =
    mappingDialog &&
    overlappingMapping(
      automaticLinks,
      mappingPhrase!,
      matchCase,
      mappingDialog.adding ? undefined : mappingPhrase,
    );
  const currentMapping =
    mappingDialog && !mappingDialog.adding
      ? terminologyTarget(automaticLinks[mappingDialog.phrase])
      : undefined;
  const snomedMappings = [
    ...Object.entries(automaticLinks).map(([label, value]) => {
      const { target, matchCase } = terminologyTarget(value);
      return { label, target, matchCase, automatic: true };
    }),
    ...explicitSnomedLinks(body).map(({ id, label }) => ({
      label,
      target: id,
      automatic: false,
      matchCase: true,
    })),
  ].sort((a, b) => a.label.localeCompare(b.label));
  const studentAssignments = contributorIds(
    frontmatter.assigned_student_reviewers,
  );
  const professionalAssignments = contributorIds(
    frontmatter.assigned_reviewers,
  );
  const reviewData = savedDocument.data;
  const savedAuthors = contributorIds(reviewData.authors);
  const savedActiveAuthor = contributorIds(reviewData.active_author)[0];
  const independentReviewer = (id: string) => id !== savedActiveAuthor && !savedAuthors.includes(id);
  const qualifiedReviewers = contributorIds(reviewData.assigned_reviewers).filter(independentReviewer);
  const studentReviewers = contributorIds(reviewData.assigned_student_reviewers).filter(independentReviewer);
  const ownReviews = [
    ...(isStudentReviewer && studentReviewers.includes(normalizedUser.id)
      ? [{ kind: "student" as const, reviewer: normalizedUser.id, label: "Student review" }]
      : []),
    ...(!isEditor && isReviewer && qualifiedReviewers.includes(normalizedUser.id)
      ? [{ kind: "professional" as const, reviewer: normalizedUser.id, label: "Qualified review" }]
      : []),
  ];
  const activeAuthorCredited = contributorIds(frontmatter.authors).includes(
    contributorIds(frontmatter.active_author)[0],
  );
  const declarationComplete = aiAssistanceDeclaration(frontmatter) !== "unknown";
  const reviewGuidance = hasUnsavedChanges
    ? "Save the article before recording a review."
    : !activeAuthorCredited
      ? "Credit the active author before recording a review."
      : workflow.status === "in_review" && !declarationComplete
        ? "The active author needs to complete the AI declaration in Drafting."
        : undefined;
  const canRecordReview = workflow.recordReview && !reviewGuidance;
  const canRejectRevision =
    isEditor &&
    isStaged &&
    Boolean(savedSha && publishedSha) &&
    !hasUnsavedChanges &&
    !isSaving &&
    !saveConflict &&
    !isLinking &&
    !isSuggesting;

  const stageLabel = ARTICLE_STATUSES.find(([value]) => value === workflow.status)?.[1] ?? String(workflow.status);
  const articleSaveBusy = commentsBusy || isLinking || isSuggesting || diffMode || hasMetadataDraft;
  const workflowBusy = articleSaveBusy || Boolean(pendingComment);
  const metadataDirty = JSON.stringify(frontmatter) !== JSON.stringify(savedDocument.data);
  const transitions: { action: TransitionAction; label: string; available: boolean; disabled?: boolean; hint?: string }[] = [
    {
      action: "accept", label: "Accept pitch", available: workflow.transitions.accept,
      disabled: !contributorIds(frontmatter.active_author).length,
      hint: !contributorIds(frontmatter.active_author).length ? "Assign an active author in Metadata." : undefined,
    },
    { action: "start_drafting", label: "Start drafting", available: workflow.transitions.start_drafting, disabled: hasUnsavedChanges },
    {
      action: "submit", label: "Submit for review", available: workflow.transitions.submit,
      disabled: !activeAuthorCredited || !declarationComplete,
      hint: !activeAuthorCredited ? "An editor needs to credit the active author." : !declarationComplete ? "Complete the AI declaration." : undefined,
    },
    { action: "request_changes", label: "Request changes", available: workflow.transitions.request_changes, disabled: metadataDirty },
    { action: "approve", label: "Approve as editor", available: workflow.transitions.approve, disabled: hasUnsavedChanges || !activeAuthorCredited || !declarationComplete },
    {
      action: "start_revision", label: "Start private revision", available: workflow.transitions.start_revision,
      disabled: !contributorIds(frontmatter.active_author).length,
      hint: !contributorIds(frontmatter.active_author).length ? "Assign an active author in Metadata." : undefined,
    },
  ];
  const canSave = !fromPublished && (canEditContent || workflow.manageAssignments || workflow.canReply);

  function resetMarkdownMetadata() {
    setMetadataDraft(null);
    setMetadataError("");
  }

  function applyMarkdownMetadata() {
    if (!canEditContent || isSaving || metadataDraft === null) return;
    try {
      const next = applyEditableFrontmatter(
        metadataDraft,
        frontmatter,
        savedDocument.data,
        isEditor,
      );
      if (
        next.title !== frontmatter.title ||
        next.snomed_id !== frontmatter.snomed_id
      )
        setSnomedCandidates([]);
      setFrontmatter(next);
      resetMarkdownMetadata();
    } catch (error) {
      setMetadataError(
        error instanceof Error ? error.message : "Check the frontmatter YAML.",
      );
    }
  }

  const toggleMarkdownMode = () => {
    if (hasMetadataDraft) return;
    setSaveError("");
    if (diffMode) {
      setDiffMarkdown(!diffMarkdown);
      void loadDiff(diffBase, diffTarget, !diffMarkdown);
      return;
    }
    try {
      if (rawMarkdown !== null) {
        validateTreatmentDetailsSource(editor, body, frontmatter.references);
        const view = markdownViewRef.current;
        const offset = view?.scrollDOM.scrollTop
          ? view.posAtCoords(
              {
                x: view.contentDOM.getBoundingClientRect().left + 1,
                y: view.scrollDOM.getBoundingClientRect().top + 1,
              },
              false,
            )
          : 0;
        if (body !== richBody) {
          editor.commands.setContent(body);
          setBodySnapshot({
            body,
            editorMarkdown: getEditorMarkdown(editor),
          });
          setCitationGroups(editorEvidenceGroups(editor.state.doc));
          citationRange.current = null;
          setEditingCitationIds(null);
        }
        pendingRichScroll.current = { source: rawMarkdown.text, offset };
        setRawMarkdown(null);
        setResumeRaw(undefined);
        setAdvancedMarkdown(false);
      } else {
        if (richBodyChanged) {
          validateMarkdownTableRoundTrip(editor, richBody);
          validateMarkdownImageRoundTrip(editor, richBody);
          validateArticleInfoRoundTrip(editor, richBody);
          validateTreatmentDetailsRoundTrip(editor, richBody);
        }
        setMediaOpen(false);
        setEditingCitationIds(null);
        const source = rawMarkdownBody(richBody);
        const scroller = editorScrollRef.current;
        setRawMarkdown({
          ...source,
          scrollOffset: scroller
            ? markdownScrollOffset(editor, scroller, source.text)
            : 0,
        });
      }
    } catch (error) {
      setSaveError(
        error instanceof Error
          ? error.message
          : "Unable to switch editor mode.",
      );
    }
  };

  function resolveComparison(
    base: string,
  ): ArticleComparison | null | Promise<ArticleComparison | null> {
    if (base === "saved")
      return savedSha
        ? {
            body: stripArticleTitle(
              savedDocument.content,
              savedDocument.data.title,
            ),
            title: savedDocument.data.title,
            mediaRevision: savedMediaRevision,
          }
        : null;
    if (base === "published" || base === "reviewed" || base === "latest") {
      const review = latestArticleReview(savedDocument.data.review_history);
      const key = base === "reviewed" ? JSON.stringify(review ?? null) : base;
      let entry = diffCache.current[base];
      if (!entry || entry.key !== key) {
        // The initial unstaged source is either a published article or a new
        // article. The editor already has everything needed for that baseline.
        const known =
          base === "published" &&
          !initialIsStaged &&
          saveConflict !== "publication_changed"
            ? initialSha
              ? {
                  body: initialBody,
                  title: initialDocument.data.title,
                  mediaRevision: initialMediaRevision ?? undefined,
                }
              : null
            : base === "reviewed" && !review
              ? null
              : undefined;
        const promise =
          known !== undefined
            ? Promise.resolve(known)
            : loadArticleComparison(filePath, base).then((result) => {
                if (!result.success) throw new Error(result.error);
                return result.comparison;
              });
        entry = { key, promise };
        diffCache.current[base] = entry;
        // Share in-flight requests, but allow retry after a failure.
        const pending = entry;
        void promise.catch(() => {
          if (diffCache.current[base] === pending)
            delete diffCache.current[base];
        });
      }
      return entry.promise;
    }
    const revision = revisionHistory.revisions.find(
      (item) => revisionValue(item) === base,
    );
    if (!revision)
      throw new Error("Select a revision from the article history.");
    let entry = diffCache.current[base];
    if (!entry) {
      const promise = loadArticleRevision(filePath, revision.version).then(
        (result) => {
          if (!result.success) throw new Error(result.error);
          return result.comparison;
        },
      );
      entry = { key: base, promise };
      diffCache.current[base] = entry;
      const pending = entry;
      void promise.catch(() => {
        if (diffCache.current[base] === pending) delete diffCache.current[base];
      });
    }
    return entry.promise;
  }

  const missingComparison = (base: string) =>
    base === "published"
      ? "This article has no published revision."
      : base === "reviewed"
        ? "This article has no recorded review."
        : base === "saved"
          ? "This article has no saved revision."
          : base === "latest"
            ? "The latest saved article is unavailable."
            : "This article does not exist at the selected revision.";

  const loadDiff = async (
    base: string,
    target = "working",
    markdown = diffMarkdown,
  ) => {
    const request = ++diffRequest.current;
    setDiffBase(base);
    setDiffTarget(target);
    setDiffResult(null);
    setRevisionPair(null);
    lockArticleDiff(editor);
    try {
      const source = resolveComparison(base);
      if (
        target === "working" &&
        !markdown &&
        !rawMode &&
        frontmatter.review_status !== "pitch"
      ) {
        // Keep the saved baseline synchronous; no network or editor replacement.
        const comparison = source instanceof Promise ? await source : source;
        if (request !== diffRequest.current || editor.isDestroyed) return;
        setDiffResult(
          comparison
            ? {
                count: showArticleDiff(editor, comparison.body, {
                  baseline: comparison.mediaRevision,
                }),
                title: comparison.title,
                reviewedAt: comparison.reviewedAt,
              }
            : { message: missingComparison(base) },
        );
        return;
      }
      const [baseline, selected] = await Promise.all([
        source,
        target === "working"
          ? { body, title: frontmatter.title }
          : resolveComparison(target),
      ]);
      if (request !== diffRequest.current || editor.isDestroyed) return;
      if (!baseline || !selected)
        setDiffResult({
          message: missingComparison(!baseline ? base : target),
        });
      else
        setRevisionPair({
          request,
          baseline,
          target: selected,
          workingTarget: target === "working",
        });
    } catch (error) {
      if (needsReload(error)) requestStudioReload();
      if (request === diffRequest.current && !editor.isDestroyed)
        setDiffResult({
          message:
            error instanceof Error
              ? error.message
              : "Unable to load the comparison revision. Try again.",
        });
    }
  };

  function closeArticleActions() {
    setArticleActionsOpen(false);
    articleActionsTrigger.current?.focus({ preventScroll: true });
  }

  const toggleDiffMode = () => {
    if (hasMetadataDraft) return;
    setSaveError("");
    if (diffMode) {
      diffRequest.current++;
      clearArticleDiff(editor);
      setDiffMode(false);
      setRevisionPair(null);
      revisionHistory.reset();
      return;
    }
    setMediaOpen(false);
    setDiffMode(true);
    setDiffMarkdown(rawMode);
    void loadDiff("published", "working", rawMode);
  };

  function reviewSaveConflict() {
    setMediaOpen(false);
    delete diffCache.current.latest;
    setDiffMode(true);
    setDiffMarkdown(rawMode);
    if (saveConflict === "publication_changed") {
      delete diffCache.current.published;
      void loadDiff("published", "working", rawMode);
      return;
    }
    // Show changes made since our saved revision first, without touching the working copy.
    void (savedSha
      ? loadDiff("saved", "latest", rawMode)
      : loadDiff("latest", "working", rawMode));
  }

  function changeComments(update: (threads: CommentThread[]) => CommentThread[], savedBody?: string) {
    setComments(update);
    if (savedSha && isStaged) {
      const savedThreads: CommentThread[] = savedDocument.data.comments ?? [];
      void handleSave(undefined, undefined, JSON.stringify({ comments: update(savedThreads), body: savedBody }));
    }
  }

  // Submit new pending comment
  const handleSubmitPendingComment = (content: string) => {
    if (!editor || !pendingComment || !workflow.canAnnotate || commentsBusy) return false;

    const range = pendingCommentRange.current;
    const { highlightedText } = pendingComment;
    const threadId = generateCommentId();
    const before = savedSha && isStaged ? getEditorMarkdown(editor) : null;
    if (
      !range ||
      editor.state.doc.textBetween(range.from, range.to, " ") !==
        highlightedText ||
      !editor.commands.setComment(threadId, range)
    ) {
      setMessageDialog({
        title: "Select the comment text again",
        message:
          "Studio could not anchor this comment. Select the intended text and click Comment again to keep writing your note.",
      });
      return false;
    }

    const newThread: CommentThread = {
      id: threadId,
      createdAt: new Date().toISOString(),
      author: {
        id: normalizedUser.id,
        name: normalizedUser.name,
        username: normalizedUser.username,
        avatar: normalizedUser.avatar,
        role: normalizedUser.role,
      },
      content,
      highlightedText,
      status: "open",
      resolvedBy: null,
      resolvedAt: null,
      replies: [],
    };

    let savedBody: string | undefined;
    if (before !== null) {
      savedBody = preserveCommentMarkdown(savedDocument.content, before, getEditorMarkdown(editor));
      if (stripArticleCommentMarks(savedBody) !== stripArticleCommentMarks(savedDocument.content)
          || ![...savedBody.matchAll(articleCommentMark)].some((match) => match[2] === threadId)) {
        editor.commands.unsetComment(threadId);
        setMessageDialog({
          title: "Select a saved passage",
          message: "Save the article changes before commenting on this passage. Your comment text is still in the composer.",
        });
        return false;
      }
    }
    changeComments((prev) => [newThread, ...prev], savedBody);
    setActiveCommentId(threadId);
    handleCancelPendingComment();
    return true;
  };

  // Cancel pending comment
  const handleCancelPendingComment = () => {
    pendingCommentRange.current = null;
    setPendingComment(null);
  };

  function markdownCommentAnchors(threadId: string) {
    const view = markdownViewRef.current;
    if (!view) return [];
    return [...view.state.doc.toString().matchAll(articleCommentMark)].filter(
      (match) => match[2] === threadId,
    );
  }

  function updateCommentAnchors(threadId: string, resolved: boolean | null) {
    const view = markdownViewRef.current;
    if (!view) {
      if (resolved === null) editor?.commands.unsetComment(threadId);
      else editor?.commands.updateCommentStatus(threadId, resolved);
      return;
    }
    const changes = markdownCommentAnchors(threadId).map((match) => ({
      from: match.index!,
      to: match.index! + match[0].length,
      insert:
        resolved === null
          ? match[3]
          : `<mark data-comment-id="${threadId}"${resolved ? ' data-resolved="true"' : ""}>${match[3]}</mark>`,
    }));
    // The sidebar owns the thread state, so Markdown undo must leave these changes intact.
    if (changes.length)
      view.dispatch({
        changes,
        annotations: Transaction.addToHistory.of(false),
      });
  }

  // Select comment from sidebar & scroll editor to that highlight
  const handleSelectComment = (threadId: string) => {
    setActiveCommentId(threadId);
    const view = markdownViewRef.current;
    if (view) {
      const [anchor] = markdownCommentAnchors(threadId);
      if (anchor)
        view.dispatch({
          effects: MarkdownEditorView.scrollIntoView(anchor.index!, {
            y: "center",
          }),
        });
      return;
    }
    const scroller = editorScrollRef.current;
    if (!scroller || !editorContainerRef.current) return;

    const markEl = editorContainerRef.current.querySelector<HTMLElement>(
      `mark[data-comment-id="${threadId}"]`,
    );

    if (markEl) {
      scrollWithinPane(scroller, markEl.getBoundingClientRect(), "center", "smooth");
      markEl.setAttribute("data-active", "true");
      setTimeout(() => {
        markEl.removeAttribute("data-active");
      }, 1800);
    }
  };

  // Mark thread as resolved
  const handleResolveComment = (threadId: string) => {
    const resolvedAt = new Date().toISOString();
    changeComments((prev) =>
      prev.map((t) =>
        t.id === threadId
          ? {
              ...t,
              status: "resolved",
              resolvedBy: {
                id: normalizedUser.id,
                name: normalizedUser.name,
                username: normalizedUser.username,
                avatar: normalizedUser.avatar,
              },
              resolvedAt,
            }
          : t,
      ),
    );

    // Update mark in editor
    updateCommentAnchors(threadId, true);
  };

  // Re-open thread
  const handleReopenComment = (threadId: string) => {
    changeComments((prev) =>
      prev.map((t) =>
        t.id === threadId
          ? {
              ...t,
              status: "open",
              resolvedBy: null,
              resolvedAt: null,
            }
          : t,
      ),
    );

    // Update mark in editor
    updateCommentAnchors(threadId, false);
  };

  // Delete thread
  const handleDeleteComment = (threadId: string) => {
    changeComments((prev) => prev.filter((t) => t.id !== threadId));
    // Remove mark from editor
    updateCommentAnchors(threadId, null);
    if (activeCommentId === threadId) {
      setActiveCommentId(null);
    }
  };

  // Edit main comment content
  const handleEditComment = (threadId: string, newContent: string) => {
    const updatedAt = new Date().toISOString();
    changeComments((prev) =>
      prev.map((t) =>
        t.id === threadId
          ? {
              ...t,
              content: newContent,
              updatedAt,
            }
          : t,
      ),
    );
  };

  // Add reply to thread
  const handleAddReply = (threadId: string, replyContent: string) => {
    const reply = {
      id: generateReplyId(),
      createdAt: new Date().toISOString(),
      author: {
        id: normalizedUser.id,
        name: normalizedUser.name,
        username: normalizedUser.username,
        avatar: normalizedUser.avatar,
        role: normalizedUser.role,
      },
      content: replyContent,
    };

    changeComments((prev) =>
      prev.map((t) =>
        t.id === threadId
          ? {
              ...t,
              replies: [...(t.replies || []), reply],
            }
          : t,
      ),
    );
  };

  // Delete reply
  const handleDeleteReply = (threadId: string, replyId: string) => {
    changeComments((prev) =>
      prev.map((t) =>
        t.id === threadId
          ? {
              ...t,
              replies: (t.replies || []).filter((r) => r.id !== replyId),
            }
          : t,
      ),
    );
  };

  // Edit reply
  const handleEditReply = (
    threadId: string,
    replyId: string,
    newContent: string,
  ) => {
    const updatedAt = new Date().toISOString();
    changeComments((prev) =>
      prev.map((t) =>
        t.id === threadId
          ? {
              ...t,
              replies: (t.replies || []).map((r) =>
                r.id === replyId
                  ? {
                      ...r,
                      content: newContent,
                      updatedAt,
                    }
                  : r,
              ),
            }
          : t,
      ),
    );
  };

  // Save to GitHub
  async function handleSave(request?: EditorialSaveRequest, publication?: ArticlePublicationOptions, commentPayload?: string) {
    const reviewRequest = request && "kind" in request ? request : undefined;
    const transition = request && "action" in request ? request : undefined;
    const publishing = Boolean(publication);
    const allowEdits = !request && !publishing && !commentPayload;
    if (!editor || saveInFlight.current) return;
    if (commentPayload ? !savedSha || !isStaged || isSaving || Boolean(saveConflict)
      : articleSaveBusy || ((request || publishing) && workflowBusy)
        || (reviewRequest && !canRecordReview) || (!request && !publishing && !canSave)) return;
    saveInFlight.current = true;
    const started = studioSaveTime();
    let actionStarted: number | undefined;
    let actionMs: number | undefined;
    let confirmationMs: number | undefined;
    let outcome = "validation_error";
    setSaving(allowEdits ? "article" : "blocking");
    setSaveSuccess(false);
    setSaveError("");
    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const dataToSave: Record<string, any> = {
        ...frontmatter,
        comments,
      };

      // The server records reviews against the already persisted document, not
      // a reserialization of it or a new version bundled with a review.
      const usesSavedContent = Boolean(commentPayload || reviewRequest || publishing || transition?.action === "override" || transition?.action === "approve" || transition?.action === "start_drafting");
      // Serialize the clicked revision before any asynchronous work.
      const fileContent = commentPayload ?? (usesSavedContent ? savedContent : stringifyArticleDocument(body, dataToSave));
      if (!usesSavedContent && !rawMode && richBodyChanged) {
        const issues = citationErrors(
          dataToSave.references,
          editorEvidenceGroups(editor.state.doc),
        );
        if (issues.length) throw new Error(issues.join("\n"));
        validateMarkdownTableRoundTrip(editor, body);
        validateMarkdownImageRoundTrip(editor, body);
        validateArticleInfoRoundTrip(editor, body);
        validateTreatmentDetailsRoundTrip(editor, body);
      }
      if (!usesSavedContent && rawMode)
        validateTreatmentDetailsSource(editor, body, dataToSave.references);
      if (!commentPayload) {
        validateCitationDocument(fileContent);
        if (!validateArticleSynonyms(dataToSave.synonyms))
          throw new Error("Synonyms must be a list of nonempty strings.");
        terminologyLinks(dataToSave.snomed_links);
      }

      const publishArgs = [
        filePath,
        filePath.replace(/^editorial\//, "articles/"),
        fileContent,
        `Publish ${filePath} to articles`,
        savedSha,
        publishedSha,
        publication,
      ] as const;
      const saveArgs = [
        filePath,
        fileContent,
        commentPayload ? `Update comments on ${filePath}` : reviewRequest
          ? `Record ${reviewRequest.kind} review of ${filePath}`
          : transition
            ? `${transition.action.replaceAll("_", " ")}: ${filePath}`
            : `Update ${filePath} via ThaiOML Studio`,
        savedSha,
        commentPayload ? { commentsOnly: true } as const : request,
      ] as const;
      // React limits decoded action arguments to 1,000,000 slots. Next.js
      // independently limits the encoded request body to 1 MiB.
      const payload = JSON.stringify(publishing ? publishArgs : saveArgs);
      if (payload.length > 1_000_000 || new Blob([payload]).size > 1024 * 1024) {
        throw new Error(
          "This article is too large to save in Studio. Shorten the Markdown or replace inline image data with Studio image uploads, then retry.",
        );
      }
      await checkStudioVersion();
      actionStarted = studioSaveTime();
      outcome = "error";
      let result = await (
        publishing
          ? moveMarkdownFile(...publishArgs)
          : saveMarkdownFile(...saveArgs)
      ).catch((error) => {
        if (needsReload(error)) throw error;
        return null;
      });
      const actionEnded = studioSaveTime();
      actionMs = Math.round(actionEnded - actionStarted);
      if (
        !result ||
        (!result.success && "code" in result && result.code === "unconfirmed")
      ) {
        const confirmed = await confirmArticleSave(
          filePath,
          fileContent,
          savedSha,
          saveArgs[4],
          publication ? { ...publication, expectedSha: publishedSha } : undefined,
        ).catch((error) => {
          // A rejected confirmation says nothing about the original write.
          if (needsReload(error)) requestStudioReload();
          return null;
        });
        confirmationMs = Math.round(studioSaveTime() - actionEnded);
        if (confirmed) result = confirmed;
      }
      if (!result) {
        outcome = "unconfirmed";
        throw new Error(
          "Studio could not confirm whether your changes were saved. Your edits are still open. Check whether your changes appear in another tab before retrying. If you need to reload, copy your edits first or recover them from Browser drafts.",
        );
      }
      if (!result.success) {
        if ("code" in result) outcome = result.code ?? outcome;
        if (
          "code" in result &&
          (result.code === "article_changed" ||
            result.code === "publication_changed")
        ) {
          setSaveConflict(result.code);
          return;
        }
        throw new Error(result.error);
      }
      if (commentPayload) {
        const document = parseArticleDocument(result.content);
        setSaved({ source: result.content, document, sha: result.sha, mediaRevision: result.mediaRevision });
        setFrontmatter((current) => ({ ...current, comments: document.data.comments }));
        setCommentSaveRetry(null);
        setSaveConflict(null);
        delete diffCache.current.latest;
        setSaveSuccess(true);
        outcome = "confirmed";
        return;
      }
      const canonical = acceptSavedArticle(
        result.content,
        result.sha ?? null,
        result.mediaRevision,
        allowEdits ? frontmatter : undefined,
      );
      outcome = "confirmed";
      setSaveConflict(null);
      delete diffCache.current.latest;
      // For regular saves, the draft hook clears or rebases the backup from
      // the working copy and the newly confirmed revision in the same render.
      if (!allowEdits) browserDrafts.saved();
      notifyStudioDashboardChanged(normalizedUser.id);
      if (publishing) {
        diffCache.current.published = {
          key: "published",
          promise: Promise.resolve({
            body: stripArticleTitle(canonical.content, canonical.data.title),
            title: canonical.data.title,
            mediaRevision: result.mediaRevision,
          }),
        };
        setMessageDialog({
          title: "Article published",
          message:
            "Article published to the content repository. The public library will update after the next successful deployment.",
          closeEditor: true,
        });
      } else {
        const review = latestArticleReview(canonical.data.review_history);
        if (
          reviewRequest &&
          review &&
          JSON.stringify(review) !==
            JSON.stringify(
              latestArticleReview(savedDocument.data.review_history),
            )
        ) {
          // The saved review record points to the pre-review commit, not the
          // commit that recorded the review. Resolve its exact snapshot on demand.
          delete diffCache.current.reviewed;
        }
        setIsStaged(true);
        const savedBody = stripArticleTitle(canonical.content, canonical.data.title);
        if (rawMarkdown !== null)
          setRawMarkdown((current) =>
            current?.text === rawMarkdown.text ? rawMarkdownBody(savedBody) : current,
          );
        else
          setBodySnapshot({
            body: savedBody,
            editorMarkdown,
          });
        setComments(
          Array.isArray(canonical.data.comments) ? canonical.data.comments : [],
        );
        setOverrideStatus("");
        setSaveSuccess(true);
      }
    } catch (error) {
      if (needsReload(error)) return requestStudioReload();
      if (commentPayload) setCommentSaveRetry(commentPayload);
      setSaveError(
        error instanceof Error
          ? error.message
          : "Error saving document to GitHub",
      );
    } finally {
      saveInFlight.current = false;
      setSaving(null);
      if (publishing) setPublicationOverride(null);
      const end = studioSaveTime();
      performance.measure?.("studio.article.save", {
        start: started,
        end,
        detail: {
          operation: commentPayload ? "comments" : reviewRequest ? "review" : publishing ? "publish" : "save",
          outcome,
          validationMs: Math.round((actionStarted ?? end) - started),
          actionMs,
          confirmationMs,
        },
      });
    }
  }

  async function handleRejectRevision() {
    setRejectConfirmation(false);
    if (!canRejectRevision || !savedSha || !publishedSha) return;
    setSaving("blocking");
    setSaveError("");
    setSaveSuccess(false);
    try {
      await checkStudioVersion();
      const result = await rejectArticleRevision(
        filePath,
        savedSha,
        publishedSha,
      ).catch((error) => {
        if (needsReload(error)) throw error;
        throw new Error(
          "Studio could not confirm whether the revision was rejected. Check the article in Studio before retrying.",
        );
      });
      if (!result.success) {
        if (
          "code" in result &&
          (result.code === "article_changed" ||
            result.code === "publication_changed")
        ) {
          setSaveConflict(result.code);
          return;
        }
        throw new Error(result.error);
      }
      browserDrafts.saved();
      notifyStudioDashboardChanged(normalizedUser.id);
      setMessageDialog({
        title: "Revision rejected",
        message:
          "The proposed revision has been removed. The published article remains unchanged.",
        closeEditor: true,
      });
    } catch (error) {
      if (needsReload(error)) return requestStudioReload();
      setSaveError(
        error instanceof Error
          ? error.message
          : "Unable to reject the revision.",
      );
    } finally {
      setSaving(null);
    }
  }

  async function uploadMedia(form: FormData) {
    if (!savedSha || !isStaged || hasUnsavedChanges || isSaving || !canEditBody)
      throw new Error("Save the draft before uploading images.");
    setSaving("blocking");
    try {
      const url = form.get("url");
      if (typeof url === "string") {
        const attachment = await importImageUrl(url);
        form.delete("url");
        form.set("file", attachment);
      }
      form.set("filePath", filePath);
      form.set("expectedSha", savedSha);
      await checkStudioVersion();
      const { response, result } = await fetch("/api/media", {
        headers: studioHeaders(),
        method: "POST",
        body: form,
      })
        .then(async (response) => ({ response, result: await response.json() }))
        .catch(() => {
          throw new Error(
            "Studio could not confirm whether the image was uploaded. Check the saved article before retrying.",
          );
        });
      if (!response.ok) {
        if (result.code === "studio_reload_required") requestStudioReload();
        if (result.code === "article_changed")
          setSaveConflict("article_changed");
        throw new Error(result.error || "Image upload failed.");
      }
      acceptSavedArticle(result.content, result.sha, result.mediaRevision);
      return result.src as string;
    } finally {
      setSaving(null);
    }
  }

  async function removeMedia(id: string) {
    if (!savedSha || !isStaged || hasUnsavedChanges || isSaving || !canEditBody)
      throw new Error("Save the draft before deleting images.");
    setSaving("blocking");
    try {
      await checkStudioVersion();
      const result = await removeArticleMedia(filePath, savedSha, id).catch(
        (error) => {
          if (needsReload(error)) {
            requestStudioReload();
            throw error;
          }
          throw new Error(
            "Studio could not confirm whether the image was removed. Check the saved article before retrying.",
          );
        },
      );
      if (!result.success) {
        if ("code" in result && result.code === "article_changed")
          setSaveConflict("article_changed");
        throw new Error(result.error);
      }
      acceptSavedArticle(result.content, result.sha, result.mediaRevision);
    } finally {
      setSaving(null);
    }
  }

  const handleAutoLink = async () => {
    setIsLinking(true);
    try {
      const result = await autoLinkContent(
        body,
        frontmatter.title,
        frontmatter.snomed_id ?? frontmatter.id,
      );

      if ("error" in result) {
        setMessageDialog({ title: "Auto Link failed", message: result.error });
        return;
      }
      markSnomedRequest();
      const links = terminologyLinks(result.links);
      setFrontmatter((previous) => ({
        ...previous,
        snomed_links: mergeTerminologySuggestions(previous.snomed_links, links),
      }));
      setMessageDialog({
        title: "Auto Link complete",
        message: `Identified ${Object.keys(links).length} medical terms. Save the article to publish their links.`,
      });
    } catch (error) {
      if (needsReload(error)) return requestStudioReload();
      setMessageDialog({
        title: "Auto Link failed",
        message: "Error running Auto Link. Ensure RAG backend is running.",
      });
    } finally {
      setIsLinking(false);
    }
  };

  const handleFrontmatterChange = (key: string, value: unknown) => {
    setFrontmatter((prev) => ({ ...prev, [key]: value }));
  };

  const changeTitle = (value: string) => {
    setSnomedCandidates([]);
    handleFrontmatterChange("title", value);
  };
  const canEditTitle =
    canEditContent && !editingLocked && !isSuggesting && !diffMode;

  const addEditorialFolder = (division: string, section?: string) => {
    setFrontmatter((previous) => ({
      ...previous,
      editorial_division: editorialFolderValues([
        ...editorialFolderValues(previous.editorial_division),
        division,
      ]),
      ...(section && {
        editorial_section: editorialFolderValues([
          ...editorialFolderValues(previous.editorial_section),
          section,
        ]),
      }),
    }));
  };

  const removeEditorialSection = (section: string) => {
    setFrontmatter((previous) => {
      const sections = editorialFolderValues(previous.editorial_section).filter(
        (label) => label !== section,
      );
      const division = editorialSectionDivisions.get(section);
      const removeParent =
        division &&
        !sections.some(
          (label) => editorialSectionDivisions.get(label) === division,
        );
      return {
        ...previous,
        editorial_section: sections,
        ...(removeParent && {
          editorial_division: editorialFolderValues(
            previous.editorial_division,
          ).filter((label) => label.toLowerCase() !== division.toLowerCase()),
        }),
      };
    });
  };

  const handleAutoSuggestSnomed = async () => {
    if (!frontmatter.title) {
      setMessageDialog({
        title: "Article title required",
        message:
          "Please enter a title first to auto-suggest a SNOMED Concept ID.",
      });
      return;
    }
    setIsSuggesting(true);
    setSnomedCandidates([]);
    try {
      const data = await getSnomedSuggestion(frontmatter.title as string);
      if (!("error" in data)) markSnomedRequest();
      if ("error" in data) {
        setMessageDialog({
          title: "SNOMED suggestion failed",
          message: data.error,
        });
      } else if (data.candidates.length === 1) {
        handleFrontmatterChange("snomed_id", data.candidates[0].id);
      } else if (data.candidates.length > 1) {
        setSnomedCandidates(data.candidates);
      } else {
        setMessageDialog({
          title: "No matching concept",
          message:
            "No specific SNOMED concept could be confidently matched for this title.",
        });
      }
    } catch (error) {
      if (needsReload(error)) return requestStudioReload();
      setMessageDialog({
        title: "SNOMED suggestion failed",
        message:
          "Failed to auto-suggest SNOMED ID. Make sure the RAG backend is running.",
      });
    } finally {
      setIsSuggesting(false);
    }
  };

  const handleAddLink = () => {
    const previousUrl = editor.getAttributes("link").href || "";
    const { from, to } = editor.state.selection;
    const selectedText =
      from !== to ? editor.state.doc.textBetween(from, to, " ") : "";
    setLinkDialog({
      inline: { initialUrl: previousUrl, selectedText },
      mapping:
        !previousUrl && !isLinking
          ? { phrase: selectedText.trim(), adding: true }
          : undefined,
    });
  };

  const handleBodyShortcut = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (
      !richMode || event.target !== editor.view.dom || !editor.view.hasFocus() ||
      event.defaultPrevented || event.nativeEvent.isComposing || editor.view.composing ||
      event.shiftKey || event.ctrlKey === event.metaKey || event.getModifierState("AltGraph")
    ) return;

    const keys = `${event.altKey ? "Alt+" : ""}${event.key.toUpperCase()}`;
    const action = keys === linkShortcut && canEditBody && editor.isEditable ? handleAddLink
      : keys === commentShortcut && canCommentOnSelection ? handleTriggerAddComment
      : null;
    if (!action) return;
    event.preventDefault();
    if (!event.repeat) action();
  };

  function shortcutHint(label: string, keys: string) {
    return `${label} (${shortcutLabel(keys, appleShortcuts)})`;
  }

  const handleArticleInfo = (kind: ArticleInfoKind) => {
    const selection = editor.state.selection;
    const existing =
      selection instanceof NodeSelection &&
      selection.node.type.name === "articleInfo" &&
      articleInfoKind(selection.node.attrs.kind) === kind
        ? selection.node
        : null;
    setMarkerError("");
    if (kind === "treatment" && !existing) {
      const target = treatmentDetailsTarget(editor, selection);
      if (target?.existing && (!selection.empty || (selection.from > target.range.from && selection.to < target.range.to))) {
        setInfoDialog(legacyTreatmentNote(target));
        return;
      }
    }
    setInfoDialog({
      doc: editor.state.doc,
      range: existing
        ? { from: selection.from, to: selection.to }
        : { from: selection.to, to: selection.to },
      kind,
      explanation: existing?.attrs.explanation ?? "",
      format: existing?.attrs.format ?? undefined,
    });
  };

  const markerReferences: ArticleReference[] = Array.isArray(frontmatter.references)
    ? frontmatter.references.filter((reference: ArticleReference) => reference && typeof reference.id === "string")
    : [];
  const markerGroups = infoDialog?.format ? markerNoteCitationGroups(infoDialog.explanation) : [];
  const markerNumbers = infoDialog && canEditBody
    ? numberReferences(markerReferences, editorEvidenceGroups(infoDialog.doc, {
        ...infoDialog.range,
        position: infoDialog.legacyTreatment ? infoDialog.range.to : infoDialog.range.from,
        groups: markerGroups,
      }))
    : numberReferences(markerReferences, citationGroups);
  const saveMarker = (remove = false) => {
    if (!infoDialog || !canEditBody || !editor.isEditable || editor.state.doc !== infoDialog.doc) return;
    const { range: { from, to }, kind, format, legacyTreatment } = infoDialog;
    const explanation = infoDialog.explanation.trim();
    if (!remove && !explanation) return;
    if (!remove && format) {
      const missing = [...new Set(markerGroups.flat())]
        .filter(id => !markerReferences.some(reference => reference.id === id));
      if (missing.length) {
        setMarkerError(missing.map(id => `Missing reference: ${id}.`).join(" "));
        return;
      }
    }
    const tr = editor.state.tr;
    if (legacyTreatment) tr.removeMark(from, to, editor.schema.marks.treatmentDetails);
    if (remove) {
      if (!legacyTreatment) tr.delete(from, to);
    } else {
      const marks = !legacyTreatment && from < to ? infoDialog.doc.nodeAt(from)?.marks : undefined;
      const marker = editor.schema.nodes.articleInfo.create({ kind, explanation, format: format ?? null }, null, marks);
      const previousText = from === to ? infoDialog.doc.resolve(from).nodeBefore?.text : undefined;
      const content = previousText && /\S$/.test(previousText) ? [editor.schema.text(" "), marker] : marker;
      tr.replaceWith(legacyTreatment ? to : from, to, content);
    }
    if (tr.docChanged) editor.view.dispatch(tr);
    setInfoDialog(null);
    editor.commands.focus();
  };

  const handleEditLinkFromHover = (href: string, pos: number) => {
    setLinkDialog({ inline: { initialUrl: href, pos } });
  };

  const handleSaveLink = (href: string) => {
    if (!canEditBody || !editor.can().setLink({ href })) return false;
    const chain = editor.chain();
    const pos = linkDialog?.inline?.pos;
    if (pos !== undefined) chain.setTextSelection(pos);
    const applied = chain.extendMarkRange("link").setLink({ href }).focus().run();
    if (applied) closeLinkDialog();
    return applied;
  };

  const handleRemoveLinkFromDialog = () => {
    if (!canEditBody) return;
    const chain = editor.chain();
    const pos = linkDialog?.inline?.pos;
    if (pos !== undefined) chain.setTextSelection(pos);
    chain.extendMarkRange("link").unsetLink().focus().run();
    closeLinkDialog();
  };

  const handleInsertConceptLink = (id: string, term: string) => {
    if (!canEditBody) return;
    const href = `snomed:${id}`;
    if (linkDialog?.inline?.initialUrl || !editor.state.selection.empty) {
      handleSaveLink(href);
      return;
    }
    editor
      .chain()
      .focus()
      .insertContent({
        type: "text",
        text: term,
        marks: [{ type: "link", attrs: { href } }],
      })
      .run();
    closeLinkDialog();
  };

  const handleSaveMapping = (id: string, term: string) => {
    if (!canEditBody || isLinking || !mappingPhrase || mappingExists) return;
    setFrontmatter((previous) => ({
      ...previous,
      snomed_links: {
        ...terminologyLinks(previous.snomed_links),
        [mappingPhrase]: mappingTarget(term ? `${id} | ${term}` : id, matchCase),
      },
    }));
    closeLinkDialog();
  };

  // Word count & character count calculations
  const characterCount =
    rawMarkdown !== null
      ? rawMarkdown.text.length
      : editor.storage.characterCount
        ? editor.storage.characterCount.characters()
        : editor.getText().length;
  const countText = (rawMarkdown?.text ?? editor.getText()).trim();
  const wordCount = countText ? countText.split(/\s+/).length : 0;

  return (
    <div className="relative isolate flex h-[max(30rem,calc(100dvh-12rem))] min-w-0 border border-border rounded-lg overflow-hidden bg-background">
      {/* Main Document & Editor Area */}
      <div
        className="flex-1 flex flex-col min-w-0 min-h-0"
        inert={isOverlayOpen}
      >
        <StudioReload
          busy={isSaving || isLinking || isSuggesting || Boolean(commentSaveRetry || printDocument)}
          prepareResume={canEditContent ? prepareResume : undefined}
          onResumeFailure={() => setResumeFailed(true)}
          dirty={hasUnsavedChanges}
          hold={Boolean(overrideStatus || hasMetadataDraft || pendingComment || infoDialog || importOpen || mediaOpen || messageDialog || saveError || diffMode)}
          backupFailed={browserDrafts.backupFailed}
          verifyBackup={browserDrafts.verifyBackup}
          download={() => {
            const markdown = stringifyArticleDocument(body, { ...frontmatter, comments });
            const link = document.createElement("a");
            link.href = URL.createObjectURL(new Blob([markdown], { type: "text/markdown" }));
            link.download = filePath.split("/").pop() || "draft.md";
            link.click();
            setTimeout(() => URL.revokeObjectURL(link.href), 1000);
          }}
        />
        {resumeWarning && <p role="status" className="px-3 py-2 text-sm">{resumeWarning}</p>}
        {(saveError || (commentSaveRetry && !saveConflict)) && (
          <div className="p-3">
            {saveError && <p role="alert" className="text-red-600 whitespace-pre-line">{saveError}</p>}
            {commentSaveRetry && !saveConflict && (
              <button type="button" className="mt-2 text-sm underline" disabled={isSaving}
                onClick={() => void handleSave(undefined, undefined, commentSaveRetry)}>
                Retry saving comments
              </button>
            )}
          </div>
        )}
        {saveConflict && (
          <div className="p-3 border-b border-border text-sm">
            <p role="alert" className="text-red-600">
              {saveConflict === "publication_changed"
                ? "The published article has changed since you opened this tab."
                : "This article has changed since you opened or last saved it."}{" "}
              Your edits are still open. Review the changes, then open the
              article in another tab and apply your edits to the latest version.
              If asked to recover unsaved edits, close the recovery dialog.
            </p>
            {!diffMode && (
              <button
                type="button"
                onClick={reviewSaveConflict}
                disabled={
                  isSaving ||
                  isLinking ||
                  isSuggesting ||
                  hasMetadataDraft ||
                  !!pendingComment ||
                  !!linkDialog ||
                  termSearchOpen
                }
                className="mt-2 rounded-md border border-border bg-surface px-3 py-1.5 font-medium text-foreground disabled:opacity-50"
              >
                Review changes
              </button>
            )}
            {diffMode && (
              <p className="mt-1 text-foreground-muted">
                The comparison shows the title and body. Check article details
                and references separately in the latest article.
              </p>
            )}
          </div>
        )}
        {!diffMode && (
          <section aria-label="Article workflow" className="flex flex-wrap items-center gap-2 border-b border-border px-3 py-2 text-sm">
            <span aria-live="polite" className="article-status rounded-full bg-surface px-2 py-1 font-semibold" data-status={String(workflow.status)}>
              {stageLabel}
            </span>
            {transitions.filter(({ available }) => available).map(({ action, label, disabled, hint }) => (
              <div key={action} className="flex flex-wrap items-center gap-2">
                <button type="button" className="rounded-md border border-border px-2 py-1 font-medium disabled:opacity-50"
                  onClick={() => handleSave({ action })} disabled={workflowBusy || disabled}>
                  {label}
                </button>
                {hint && <span className="text-xs text-foreground-muted">{hint}</span>}
              </div>
            ))}
            {workflow.publish && (
              <button type="button" className="rounded-md bg-foreground px-2 py-1 font-medium text-background disabled:opacity-50"
                onClick={() => setPublicationOverride(false)}
                disabled={workflowBusy || hasUnsavedChanges || !declarationComplete || !activeAuthorCredited}>
                Publish
              </button>
            )}
            {workflow.publish && (!declarationComplete || !activeAuthorCredited) && (
              <span className="text-xs text-foreground-muted">
                Publication requires author credit and a completed AI declaration.
              </span>
            )}
            {workflow.override && (
              <div role="group" aria-label="Override stage" className="flex flex-wrap items-center gap-2 rounded-md border border-border px-2 py-1 text-xs">
                <span className="font-medium">Override stage</span>
                <SelectField aria-label="Override destination" value={overrideStatus} compact
                  onValueChange={(value) => setOverrideStatus(value as ArticleStatus | "")}
                  options={[["", "Select stage"], ...ARTICLE_STATUSES.filter(([value]) => value !== workflow.status)]} />
                <button type="button" className="rounded border border-border px-2 py-1 disabled:opacity-50"
                  disabled={workflowBusy || hasUnsavedChanges || !overrideStatus ||
                    (!declarationComplete && ["in_review", "approved", "published"].includes(overrideStatus))}
                  onClick={() => {
                    if (overrideStatus === "published") return setPublicationOverride(true);
                    if (overrideStatus) return handleSave({ action: "override", status: overrideStatus });
                  }}>
                  Apply override
                </button>
                {hasUnsavedChanges && (
                  <span className="text-foreground-muted">Save your edits before applying an override.</span>
                )}
              </div>
            )}
            {workflow.recordReview && ownReviews.length > 0 && (
              <ReviewConfirmation
                key={`own-${savedSha}`}
                recording={false}
                options={ownReviews}
                disabled={workflowBusy || !canRecordReview}
                guidance={reviewGuidance}
                currentUserId={normalizedUser.id}
                onConfirm={handleSave}
              />
            )}
            {workflow.recordReview && isEditor && qualifiedReviewers.length > 0 && (
              <ReviewConfirmation
                key={`qualified-${savedSha}`}
                recording
                options={qualifiedReviewers.map(id => ({
                  kind: "professional", reviewer: id, label: contributorLabel(id),
                }))}
                disabled={workflowBusy || !canRecordReview}
                guidance={reviewGuidance}
                currentUserId={normalizedUser.id}
                onConfirm={handleSave}
              />
            )}
          </section>
        )}
        {browserDrafts.backupFailed && (
          <p role="status" className="px-3 py-2 text-sm text-foreground-muted">
            Browser storage is unavailable. Copy any unsaved edits before
            closing or reloading.
          </p>
        )}
        <BrowserDraftRecovery
          drafts={browserDrafts.drafts}
          savedSha={savedSha}
          busy={
            isSaving ||
            isLinking ||
            isSuggesting ||
            diffMode ||
            hasMetadataDraft ||
            (!workflow.editDraft && !workflow.editPitch && !workflow.canReply)
          }
          dirty={hasUnsavedChanges}
          onRestore={restoreBrowserDraft}
          onDiscard={browserDrafts.discard}
        />
        {importOpen && (
          <ImportMarkdownDialog
            onImport={importMarkdown}
            onClose={() => setImportOpen(false)}
          />
        )}
        <div
          className={`bg-surface border-b border-border p-2 flex flex-wrap gap-1 shrink-0 relative z-20 ${diffMode ? "items-stretch" : "items-center"} ${richMode ? "" : "justify-end"}`}
        >
          {(!previewMode || diffMode) && (
            <div
              ref={articleActionsRef}
              className={`relative ${richMode ? "mr-1 border-r border-border pr-1" : "mr-auto"}`}
              onBlur={(event) => {
                if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget))
                  setArticleActionsOpen(false);
              }}
              onKeyDown={(event) => {
                if (articleActionsOpen && event.key === "Escape") {
                  event.stopPropagation();
                  closeArticleActions();
                }
              }}
            >
              <button
                type="button"
                ref={articleActionsTrigger}
                onClick={(event) => {
                  event.currentTarget.focus({ preventScroll: true });
                  setArticleActionsOpen((open) => !open);
                }}
                aria-expanded={articleActionsOpen}
                aria-label="Article actions"
                title="Article actions"
                className="rounded p-1.5 text-foreground-muted transition hover:bg-border/60 hover:text-foreground"
              >
                <Menu aria-hidden="true" className="h-4 w-4" />
              </button>
              {articleActionsOpen && (
                <div
                  role="group"
                  aria-label="Article actions"
                  className="absolute left-0 top-full z-50 mt-1 grid w-48 gap-0.5 rounded-md border border-border bg-surface p-1 text-sm text-foreground shadow-lg"
                >
                  <button
                    type="button"
                    onClick={() => {
                      closeArticleActions();
                      setImportOpen(true);
                    }}
                    disabled={!canImportMarkdown}
                    className="flex items-center gap-2 rounded px-2 py-1.5 text-left hover:bg-border/60 disabled:opacity-50"
                    title={
                      !workflow.editDraft
                        ? "Only the active author can import Markdown in Drafting"
                        : hasUnsavedChanges
                          ? "Save your open edits before importing"
                          : "Import a complete article Markdown document"
                    }
                  >
                    <FileInput aria-hidden="true" className="h-4 w-4" />
                    Import Markdown
                  </button>
                  {!diffMode && (
                    <button
                      type="button"
                      onClick={() => {
                        closeArticleActions();
                        toggleDiffMode();
                      }}
                      disabled={
                        isSaving ||
                        isLinking ||
                        isSuggesting ||
                        hasMetadataDraft ||
                        frontmatter.review_status === "pitch" ||
                        !!pendingComment ||
                        !!linkDialog ||
                        termSearchOpen
                      }
                      className="flex items-center gap-2 rounded px-2 py-1.5 text-left hover:bg-border/60 disabled:opacity-50"
                      title="Compare the article body with saved, reviewed or published versions"
                    >
                      <GitCompare aria-hidden="true" className="h-4 w-4" />
                      Show comparison
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      closeArticleActions();
                      setPrintDocument({ content: body, data: frontmatter });
                    }}
                    disabled={
                      Boolean(printDocument) ||
                      hasMetadataDraft ||
                      frontmatter.review_status === "pitch"
                    }
                    className="flex items-center gap-2 rounded px-2 py-1.5 text-left hover:bg-border/60 disabled:opacity-50"
                  >
                    <Printer aria-hidden="true" className="h-4 w-4" />
                    Print
                  </button>
                </div>
              )}
            </div>
          )}
          {richMode && (
            <>
              <fieldset
                disabled={!canEditBody}
                className="contents disabled:[&>*]:opacity-50"
              >
                {/* History */}
                <div className="flex items-center border-r border-border pr-1 mr-1">
                  <button
                    type="button"
                    onClick={() => editor.chain().focus().undo().run()}
                    disabled={!editor.can().undo()}
                    className="p-1.5 rounded text-foreground-muted hover:text-foreground hover:bg-border/60 disabled:opacity-40 transition"
                    aria-label="Undo"
                    aria-keyshortcuts={ariaShortcut("Z", appleShortcuts)}
                    title={shortcutHint("Undo", "Z")}
                  >
                    <Undo2 className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => editor.chain().focus().redo().run()}
                    disabled={!editor.can().redo()}
                    className="p-1.5 rounded text-foreground-muted hover:text-foreground hover:bg-border/60 disabled:opacity-40 transition"
                    aria-label="Redo"
                    aria-keyshortcuts={ariaShortcut(appleShortcuts ? "Shift+Z" : "Y", appleShortcuts)}
                    title={shortcutHint("Redo", appleShortcuts ? "Shift+Z" : "Y")}
                  >
                    <Redo2 className="w-4 h-4" />
                  </button>
                </div>

                <div
                  role="group"
                  aria-label="Text formatting"
                  className="mr-1 flex flex-wrap items-center gap-1 border-r border-border pr-1"
                >
                  <InlineFormatButtons
                    appleShortcuts={appleShortcuts}
                    bold={editor.isActive("bold")}
                    italic={editor.isActive("italic")}
                    onBold={() => editor.chain().focus().toggleBold().run()}
                    onItalic={() => editor.chain().focus().toggleItalic().run()}
                  />
                  <button
                    type="button"
                    onClick={() => editor.chain().focus().toggleStrike().run()}
                    className={`p-1.5 rounded text-xs transition ${
                      editor.isActive("strike")
                        ? "bg-border text-foreground-strong"
                        : "text-foreground-muted hover:text-foreground hover:bg-border/60"
                    }`}
                    aria-label="Strikethrough"
                    aria-keyshortcuts={ariaShortcut("Shift+S", appleShortcuts)}
                    title={shortcutHint("Strikethrough", "Shift+S")}
                  >
                    <Strikethrough className="w-4 h-4" />
                  </button>
                  <TextColorPickerDropdown
                    currentColor={
                      editor.isActive("textColor")
                        ? (editor.getAttributes("textColor").color as TextColor)
                        : null
                    }
                    onSelect={(color) =>
                      editor.chain().focus().setTextColor(color).run()
                    }
                    onClear={() => editor.chain().focus().unsetTextColor().run()}
                  />
                  <HighlightPickerDropdown
                    currentColor={
                      editor.isActive("highlight")
                        ? (editor.getAttributes("highlight")
                            .color as HighlightColor)
                        : null
                    }
                    onSelect={(color) =>
                      editor.chain().focus().setHighlight({ color }).run()
                    }
                    onClear={() => editor.chain().focus().unsetHighlight().run()}
                  />
                </div>

                <div
                  role="group"
                  aria-label="Headings and lists"
                  className="mr-1 flex flex-wrap items-center gap-1 border-r border-border pr-1"
                >
                  <button
                    type="button"
                    onClick={() =>
                      editor.chain().focus().toggleHeading({ level: 2 }).run()
                    }
                    className={`px-2 py-1 rounded text-xs font-bold transition ${
                      editor.isActive("heading", { level: 2 })
                        ? "bg-border text-foreground-strong"
                        : "text-foreground-muted hover:text-foreground hover:bg-border/60"
                    }`}
                    aria-label="Heading 2"
                    aria-keyshortcuts={ariaShortcut("Alt+2", appleShortcuts)}
                    title={shortcutHint("Heading 2", "Alt+2")}
                  >
                    <Heading2 className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      editor.chain().focus().toggleHeading({ level: 3 }).run()
                    }
                    className={`px-2 py-1 rounded text-xs font-bold transition ${
                      editor.isActive("heading", { level: 3 })
                        ? "bg-border text-foreground-strong"
                        : "text-foreground-muted hover:text-foreground hover:bg-border/60"
                    }`}
                    aria-label="Heading 3"
                    aria-keyshortcuts={ariaShortcut("Alt+3", appleShortcuts)}
                    title={shortcutHint("Heading 3", "Alt+3")}
                  >
                    <Heading3 className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      editor.chain().focus().toggleBulletList().run()
                    }
                    className={`p-1.5 rounded text-xs transition ${
                      editor.isActive("bulletList")
                        ? "bg-border text-foreground-strong"
                        : "text-foreground-muted hover:text-foreground hover:bg-border/60"
                    }`}
                    aria-label="Bullet List"
                    aria-keyshortcuts={ariaShortcut("Shift+8", appleShortcuts)}
                    title={shortcutHint("Bullet List", "Shift+8")}
                  >
                    <List className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      editor.chain().focus().toggleOrderedList().run()
                    }
                    className={`p-1.5 rounded text-xs transition ${
                      editor.isActive("orderedList")
                        ? "bg-border text-foreground-strong"
                        : "text-foreground-muted hover:text-foreground hover:bg-border/60"
                    }`}
                    aria-label="Ordered List"
                    aria-keyshortcuts={ariaShortcut("Shift+7", appleShortcuts)}
                    title={shortcutHint("Ordered List", "Shift+7")}
                  >
                    <ListOrdered className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      editor.chain().focus().toggleBlockquote().run()
                    }
                    className={`p-1.5 rounded text-xs transition ${
                      editor.isActive("blockquote")
                        ? "bg-border text-foreground-strong"
                        : "text-foreground-muted hover:text-foreground hover:bg-border/60"
                    }`}
                    aria-label="Blockquote"
                    aria-keyshortcuts={ariaShortcut("Shift+B", appleShortcuts)}
                    title={shortcutHint("Blockquote", "Shift+B")}
                  >
                    <Quote className="w-4 h-4" />
                  </button>
                </div>

                <TableToolbar editor={editor} />
                {([
                  ["information", "Insert / edit information marker"],
                  ["mnemonic", "Insert / edit mnemonic"],
                  ["treatment", "Insert / edit treatment marker"],
                ] as const).map(([kind, label]) => (
                  <button
                    key={kind}
                    type="button"
                    title={label}
                    aria-label={label}
                    aria-haspopup="dialog"
                    className="p-1.5 rounded text-foreground-muted hover:bg-border/60 disabled:opacity-40"
                    disabled={!canInsertMarker}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => handleArticleInfo(kind)}
                  >
                    <span aria-hidden="true" className="article-marker-icon" data-icon={kind} />
                  </button>
                ))}
                <button
                  type="button"
                  title="Insert image"
                  aria-label="Insert image"
                  aria-haspopup="dialog"
                  className="p-1.5 rounded text-foreground-muted hover:bg-border/60"
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => setMediaOpen(true)}
                >
                  <ImagePlus className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={handleAddLink}
                  aria-label="Insert / Edit Link"
                  aria-haspopup="dialog"
                  className={`p-1.5 rounded text-xs transition ${
                    editor.isActive("link")
                      ? "bg-border text-foreground-strong"
                      : "text-foreground-muted hover:text-foreground hover:bg-border/60"
                  }`}
                  aria-keyshortcuts={ariaShortcut(linkShortcut)}
                  title={shortcutHint("Insert / Edit Link", linkShortcut)}
                >
                  <LinkIcon className="w-4 h-4" />
                </button>
                {editor.isActive("link") && (
                  <button
                    type="button"
                    onClick={() => editor.chain().focus().unsetLink().run()}
                    className="p-1.5 rounded text-xs text-foreground-muted hover:text-foreground hover:bg-border/60 transition"
                    title="Remove Link"
                  >
                    <Unlink className="w-4 h-4" />
                  </button>
                )}

                <div className="w-px h-5 bg-border mx-1" />
              </fieldset>
              {/* Google Docs Comment Button */}
              <button
                type="button"
                onClick={handleTriggerAddComment}
                disabled={!canCommentOnSelection}
                className="px-2.5 py-1.5 rounded-md border border-border transition flex items-center gap-1.5 text-xs font-medium disabled:opacity-50 text-foreground-muted hover:text-foreground hover:bg-background"
                aria-keyshortcuts={ariaShortcut(commentShortcut)}
                title={shortcutHint("Add Comment on Selection", commentShortcut)}
              >
                <MessageSquarePlus className="w-4 h-4" />
                <span className="sr-only">Comment</span>
                {openCommentsCount > 0 && (
                  <span className="ml-0.5 px-1.5 py-0.2 rounded-full bg-border text-foreground text-[10px] font-bold">
                    {openCommentsCount}
                  </span>
                )}
              </button>
            </>
          )}
          {diffMode && (
            <button
              type="button"
              className="flex items-center gap-1.5 rounded-md border border-transparent bg-foreground px-2.5 py-1.5 text-xs font-medium text-background transition hover:opacity-90"
              onClick={() => {
                toggleDiffMode();
                closeArticleActions();
              }}
            >
              <X aria-hidden="true" className="h-4 w-4" />
              Exit comparison
            </button>
          )}
          {(!previewMode || diffMode) && (
            <button
              type="button"
              onClick={toggleMarkdownMode}
              aria-pressed={diffMode ? diffMarkdown : rawMode}
              disabled={
                !diffMode &&
                (isSaving ||
                  isLinking ||
                  isSuggesting ||
                  hasMetadataDraft ||
                  !!pendingComment ||
                  !!linkDialog ||
                  termSearchOpen)
              }
              className={`px-2.5 py-1.5 rounded-md border border-border transition flex items-center gap-1.5 text-xs font-medium disabled:opacity-50 ${(diffMode ? diffMarkdown : rawMode) ? "bg-border text-foreground" : "text-foreground-muted hover:text-foreground hover:bg-background"}`}
              title={
                diffMode
                  ? "Toggle Markdown comparison"
                  : "Toggle raw Markdown mode"
              }
            >
              <Code className="w-4 h-4" />
              <span className="sr-only">Markdown</span>
            </button>
          )}
          {rawMode && !diffMode && !previewMode && (
            <button
              type="button"
              onClick={() => setAdvancedMarkdown((open) => !open)}
              aria-pressed={advancedMarkdown}
              disabled={
                !canEditContent || isSaving ||
                isLinking ||
                isSuggesting ||
                hasMetadataDraft ||
                !!linkDialog
              }
              className={`px-2.5 py-1.5 rounded-md border border-border transition text-xs font-medium disabled:opacity-50 ${advancedMarkdown ? "bg-border text-foreground" : "text-foreground-muted hover:text-foreground hover:bg-background"}`}
            >
              Advanced Markdown
            </button>
          )}
          {!diffMode && (
            <button
              type="button"
              onClick={() => {
                setMediaOpen(false);
                setPreviewMode((open) => !open);
              }}
              aria-pressed={previewMode}
              disabled={
                !previewMode &&
                (isSaving ||
                  isLinking ||
                  isSuggesting ||
                  hasMetadataDraft ||
                  frontmatter.review_status === "pitch" ||
                  !!pendingComment ||
                  !!linkDialog ||
                  termSearchOpen)
              }
              className={`px-2.5 py-1.5 rounded-md border border-border transition flex items-center gap-1.5 text-xs font-medium disabled:opacity-50 ${previewMode ? "bg-border text-foreground" : "text-foreground-muted hover:text-foreground hover:bg-background"}`}
              title={previewMode ? "Return to editor" : "Preview article"}
            >
              <Eye className="w-4 h-4" />
              <span className="sr-only">
                {previewMode ? "Back to editor" : "Preview"}
              </span>
            </button>
          )}
          {/* Sidebar toggle button */}
          {showSidebarToggle && (
            <button
              type="button"
              ref={sidebarToggleRef}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() =>
                isSidebarOpen ? closeSidebar() : setIsSidebarOpen(true)
              }
              aria-expanded={isSidebarOpen}
              aria-controls="studio-article-sidebar"
              aria-label={
                isSidebarOpen
                  ? "Collapse article details"
                  : "Expand article details"
              }
              className={`px-2.5 py-1.5 rounded-md border border-border transition flex items-center gap-1.5 text-xs font-medium ${isSidebarOpen ? "bg-background text-foreground" : "text-foreground-muted hover:text-foreground hover:bg-background"}`}
              title={
                isSidebarOpen
                  ? "Collapse article details"
                  : "Expand article details"
              }
            >
              {isSidebarOpen ? (
                <PanelRightClose className="w-4 h-4" />
              ) : (
                <PanelRight className="w-4 h-4" />
              )}
              <span className="sr-only">Details</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setShortcutsOpen(true)}
            aria-label="Keyboard shortcuts"
            aria-haspopup="dialog"
            title="Keyboard shortcuts"
            className="rounded p-1.5 text-foreground-muted hover:bg-border/60"
          >
            <Keyboard aria-hidden="true" className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => handleSave()}
            disabled={!canSave || articleSaveBusy}
            aria-keyshortcuts={ariaShortcut(saveShortcut)}
            title={
              isSaving ? savingLabel : showSaved ? "Saved!" : shortcutHint("Save to GitHub", saveShortcut)
            }
            className={`px-4 py-1.5 text-xs rounded-md border font-semibold transition flex items-center gap-1.5 disabled:opacity-50 ${
              showSaved
                ? "border-green-200 bg-green-100 text-green-800 dark:border-green-800 dark:bg-green-950 dark:text-green-200"
                : hasUnsavedChanges
                  ? "border-transparent bg-foreground text-background shadow-xs hover:opacity-90"
                  : "border-border text-foreground-muted hover:text-foreground hover:bg-background"
            }`}
          >
            {isSaving ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>{savingLabel}</span>
              </>
            ) : showSaved ? (
              <>
                <Check className="w-3.5 h-3.5" />
                <span className="sr-only">Saved!</span>
              </>
            ) : (
              <>
                <Save className="w-3.5 h-3.5" />
                <span className="sr-only">Save to GitHub</span>
              </>
            )}
          </button>
        </div>

        {diffMode && (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 text-xs border-b border-border bg-surface text-foreground-muted">
            <div className="flex min-w-0 items-center gap-2">
              <label htmlFor="compare-version" className="shrink-0">Compare version</label>
              <SelectField id="compare-version" value={diffTarget} compact
                onValueChange={(value) => void loadDiff(diffBase, value)}
                options={[["working", "Working article"], ...comparisonOptions]} />
            </div>
            <div className="flex min-w-0 items-center gap-2">
              <label htmlFor="compare-with" className="shrink-0">Compare with</label>
              <SelectField id="compare-with" value={diffBase} compact
                onValueChange={(value) => void loadDiff(value, diffTarget)}
                options={comparisonOptions} />
            </div>
            {savedSha && <RevisionHistoryControls {...revisionHistory} />}
            <span>Read-only</span>
            <div
              role="status"
              className="flex flex-wrap items-center gap-x-3 gap-y-1"
            >
              {diffResult === null ? (
                <span className="flex items-center gap-1">
                  <Loader2 className="w-3.5 h-3.5 animate-spin" /> Loading
                  comparison…
                </span>
              ) : "message" in diffResult ? (
                <span>{diffResult.message}</span>
              ) : (
                <>
                  {diffResult.reviewedAt && (
                    <span>Reviewed {diffResult.reviewedAt.slice(0, 10)}</span>
                  )}
                  {diffResult.count > 0 ||
                  (diffResult.title !== undefined &&
                    diffResult.title !==
                      (diffTarget === "working"
                        ? frontmatter.title
                        : diffResult.targetTitle)) ? (
                    <>
                      <span className="theme-highlight-emerald px-1 rounded">
                        Added or changed
                      </span>
                      <del className="theme-highlight-rose theme-text-red px-1 rounded">
                        Removed
                      </del>
                    </>
                  ) : (
                    <span>
                      {diffMarkdown
                        ? "No changes in the Markdown body."
                        : "No changes in the rich-text body."}
                    </span>
                  )}
                </>
              )}
            </div>
          </div>
        )}
        <div
          ref={editorScrollRef}
          className="flex-1 min-h-0 min-w-0 overflow-y-auto overscroll-contain flex flex-col"
        >
          {mediaOpen && richMode && (
            <MediaPanel
              editor={editor}
              slug={articleSlug(filePath)}
              inventory={mediaInventory(savedDocument.data.media_inventory)}
              busy={isSaving || isLinking || isSuggesting}
              canInsert={canEditBody}
              canManage={
                canEditBody &&
                isStaged &&
                Boolean(savedSha) &&
                !hasUnsavedChanges &&
                !saveConflict
              }
              onUpload={uploadMedia}
              onRemove={removeMedia}
              onClose={() => setMediaOpen(false)}
            />
          )}
          {/* Warning Banner for Active Author */}
          {showActiveAuthorWarning && workflow.status === "drafting" &&
            frontmatter.active_author &&
            frontmatter.active_author !== normalizedUser.id && (
              <div
                role="alert"
                className="bg-amber-50 dark:bg-amber-950/40 border-b border-amber-200 dark:border-amber-800 px-4 py-2 text-xs text-amber-800 dark:text-amber-200 flex items-center justify-center font-medium"
              >
                {contributorLabel(frontmatter.active_author)} is currently the active author
                and can edit the draft.
              </div>
            )}

          {/* Floating Bubble Menu on text selection */}
          {editor && richMode && (
            <BubbleMenu
              editor={editor}
              className="flex items-center gap-1 bg-surface border border-border rounded-lg p-1 shadow-xl text-foreground text-xs z-30 animate-in fade-in zoom-in-95 duration-150"
            >
              <fieldset
                disabled={!canEditBody}
                className="flex items-center gap-1 disabled:opacity-50"
              >
                <InlineFormatButtons
                  bold={editor.isActive("bold")}
                  italic={editor.isActive("italic")}
                  onBold={() => editor.chain().focus().toggleBold().run()}
                  onItalic={() => editor.chain().focus().toggleItalic().run()}
                />
                <button
                  type="button"
                  onClick={() => editor.chain().focus().toggleStrike().run()}
                  className={`p-1.5 rounded transition ${
                    editor.isActive("strike")
                      ? "bg-border text-foreground-strong"
                      : "hover:bg-border/60 text-foreground-muted hover:text-foreground"
                  }`}
                  title="Strikethrough"
                >
                  <Strikethrough className="w-3.5 h-3.5" />
                </button>

                <div className="w-px h-4 bg-border mx-0.5" />

                {/* Floating Text Color & Highlight Pickers */}
                <TextColorPickerDropdown
                  compact
                  currentColor={
                    editor.isActive("textColor")
                      ? (editor.getAttributes("textColor").color as TextColor)
                      : null
                  }
                  onSelect={(color) =>
                    editor.chain().focus().setTextColor(color).run()
                  }
                  onClear={() => editor.chain().focus().unsetTextColor().run()}
                />
                <HighlightPickerDropdown
                  compact
                  currentColor={
                    editor.isActive("highlight")
                      ? (editor.getAttributes("highlight")
                          .color as HighlightColor)
                      : null
                  }
                  onSelect={(color) =>
                    editor.chain().focus().setHighlight({ color }).run()
                  }
                  onClear={() => editor.chain().focus().unsetHighlight().run()}
                />

                <div className="w-px h-4 bg-border mx-0.5" />

                <button
                  type="button"
                  onClick={handleAddLink}
                  aria-label="Insert / Edit Link"
                  aria-haspopup="dialog"
                  className={`p-1.5 rounded transition ${
                    editor.isActive("link")
                      ? "bg-border text-foreground-strong"
                      : "hover:bg-border/60 text-foreground-muted hover:text-foreground"
                  }`}
                  aria-keyshortcuts={ariaShortcut(linkShortcut)}
                  title={shortcutHint("Link", linkShortcut)}
                >
                  <LinkIcon className="w-3.5 h-3.5" />
                </button>

                <div className="w-px h-4 bg-border mx-0.5" />
              </fieldset>
              {/* Floating "+ Comment" action */}
              <button
                type="button"
                onClick={handleTriggerAddComment}
                disabled={!canCommentOnSelection}
                className="p-1.5 rounded transition hover:bg-border/60 text-foreground-muted hover:text-foreground disabled:opacity-50"
                aria-keyshortcuts={ariaShortcut(commentShortcut)}
                title={shortcutHint("Add Comment", commentShortcut)}
              >
                <MessageSquarePlus className="w-3.5 h-3.5" />
                <span className="sr-only">Comment</span>
              </button>
            </BubbleMenu>
          )}

          {/* The article title belongs to frontmatter, outside both body editors. */}
          {(!previewMode || diffMode) &&
            (!advancedMarkdown || diffMode) &&
            (!diffMode || diffTarget === "working" || revisionPair) && (
              <h1 className="px-4 sm:px-8 pt-4 sm:pt-8 pb-2 text-4xl font-semibold leading-tight text-foreground shrink-0 wrap-anywhere">
                {canEditTitle ? (
                  <textarea
                    aria-label="Article heading"
                    rows={1}
                    value={frontmatter.title || ""}
                    onChange={(event) =>
                      changeTitle(event.target.value.replace(/[\r\n]+/g, " "))
                    }
                    onKeyDown={(event) => {
                      if (event.key === "Enter") event.preventDefault();
                    }}
                    placeholder="Untitled article"
                    className="block w-full resize-none overflow-hidden field-sizing-content bg-transparent rounded focus:outline-none focus-visible:ring-1 focus-visible:ring-accent"
                  />
                ) : diffMode &&
                  diffResult &&
                  "count" in diffResult &&
                  diffResult.title !== undefined &&
                  diffResult.title !==
                    (diffTarget === "working"
                      ? frontmatter.title
                      : diffResult.targetTitle) ? (
                  <>
                    <del className="theme-highlight-rose theme-text-red">
                      {diffResult.title}
                    </del>{" "}
                    <span className="theme-highlight-emerald">
                      {diffTarget === "working"
                        ? frontmatter.title
                        : diffResult.targetTitle}
                    </span>
                  </>
                ) : (
                  (diffMode && diffTarget !== "working"
                    ? revisionPair?.target.title
                    : frontmatter.title) || "Untitled article"
                )}
              </h1>
            )}
          {advancedMarkdown && !previewMode && !diffMode && (
            <fieldset
              disabled={!canEditContent || isSaving}
              className="shrink-0 space-y-2 border-b border-border bg-surface px-4 py-3"
            >
              <label
                htmlFor="studio-markdown-frontmatter"
                className="block text-sm font-semibold"
              >
                Editable frontmatter (YAML)
              </label>
              <textarea
                id="studio-markdown-frontmatter"
                spellCheck={false}
                value={metadataDraft ?? metadataSource}
                onChange={(event) => {
                  setMetadataDraft(
                    event.target.value === metadataSource
                      ? null
                      : event.target.value,
                  );
                  setMetadataError("");
                }}
                className="block h-[clamp(5rem,25dvh,14rem)] w-full resize-y rounded-md border border-border bg-background p-2 font-mono text-sm"
              />
              {hasMetadataDraft && (
                <p className="text-xs text-foreground-muted">
                  Apply the YAML to include your changes in the article and its
                  browser draft.
                </p>
              )}
              {metadataError && (
                <p role="alert" className="text-sm text-red-600">
                  {metadataError}
                </p>
              )}
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={!hasMetadataDraft}
                  onClick={applyMarkdownMetadata}
                  className="rounded-md bg-foreground px-3 py-1.5 text-xs font-medium text-background disabled:opacity-50"
                >
                  Apply metadata
                </button>
                {hasMetadataDraft && (
                  <button
                    type="button"
                    onClick={resetMarkdownMetadata}
                    className="rounded-md border border-border px-3 py-1.5 text-xs font-medium"
                  >
                    Discard YAML edits
                  </button>
                )}
              </div>
            </fieldset>
          )}
          {/* Editor Content Area */}
          {frontmatter.review_status === "pitch" ? (
            !diffMode && (
              <div className="p-4 sm:p-8 bg-background flex-1 flex flex-col items-center justify-center text-foreground-muted">
                <Info className="w-12 h-12 text-foreground-muted mb-4" />
                <h3 className="text-lg font-medium text-foreground">
                  Main Body Disabled
                </h3>
                <p className="max-w-md text-center mt-2 text-sm leading-relaxed">
                  The main body of the article is disabled during the Pitch
                  phase. Please complete the abstract{" "}
                  {advancedMarkdown
                    ? "in the YAML above."
                    : "in the metadata sidebar."}
                </p>
                {!advancedMarkdown && (
                  <button
                    type="button"
                    className="mt-4 rounded-md border border-border bg-surface px-3 py-2 text-sm text-foreground"
                    onClick={() => {
                      setSidebarTab("metadata");
                      setIsSidebarOpen(true);
                    }}
                  >
                    Open metadata
                  </button>
                )}
              </div>
            )
          ) : (
            <div
              ref={editorContainerRef}
              hidden={
                rawMode ||
                (previewMode && !diffMode) ||
                (diffMode && (diffMarkdown || diffTarget !== "working"))
              }
              className={`flex-1 min-w-0 bg-background focus:outline-none [&>div]:min-h-full ${richMode ? "studio-treatment-markers" : ""}`}
            >
              <EditorContent editor={editor} onKeyDown={handleBodyShortcut} />
              {richMode && (
                <ImageDetailsGestures
                  editor={editor}
                  disabled={!canEditBody || isLinking || isSuggesting}
                />
              )}
              {diffMode && diffTarget === "working" && (
                <DiffImageGestures editor={editor} />
              )}
            </div>
          )}
          {diffMode &&
            revisionPair &&
            (diffMarkdown ? (
              <MarkdownArticleDiff
                pair={revisionPair}
                onResult={onHistoricalDiffResult}
              />
            ) : (
              <div
                className="flex-1 min-w-0 bg-background [&>div]:min-h-full"
                aria-label="Historical article comparison"
              >
                <HistoricalArticleDiff
                  key={revisionPair.request}
                  pair={revisionPair}
                  onResult={onHistoricalDiffResult}
                />
              </div>
            ))}
          {rawMarkdown !== null && (
            <RawMarkdownEditor
              value={rawMarkdown.text}
              initialScrollOffset={rawMarkdown.scrollOffset}
              resume={resumeRaw}
              onResumeFailure={() => setResumeWarning("Studio restored the article. Markdown undo and redo history could not be restored.")}
              onViewChange={onMarkdownViewChange}
              hidden={
                previewMode || diffMode || frontmatter.review_status === "pitch"
              }
              editable={canEditBody && !previewMode}
              onChange={changeRawMarkdown}
            />
          )}
          {previewMode && !diffMode && (
            <Suspense
              fallback={
                <p role="status" className="p-4 text-sm text-foreground-muted">
                  Loading preview…
                </p>
              }
            >
              <ArticlePreview
                body={body}
                metadata={frontmatter}
                filePath={filePath}
              />
            </Suspense>
          )}
        </div>

        {printDocument && (
          <Suspense fallback={<p role="status" className="sr-only">Preparing article for printing…</p>}>
            <ArticlePreview
              body={printDocument.content}
              metadata={printDocument.data}
              filePath={filePath}
              onPrintComplete={finishPrinting}
            />
          </Suspense>
        )}

        {/* Link Hover Preview and Quick Actions Popup */}
        {richMode && (
          <LinkHoverPopup
            editor={editor}
            containerRef={editorContainerRef}
            onEditLink={handleEditLinkFromHover}
            onCorrectMapping={openMappingCorrection}
            onRemoveMapping={removeMapping}
            mappingsEditable={canEditBody && !isLinking}
            editable={canEditBody}
          />
        )}

        {/* Custom Link Dialog replacing window.prompt */}
        {infoDialog && (
          <Modal title={articleInfoMarkers[infoDialog.kind].label} onClose={() => setInfoDialog(null)}>
            <form
              className="space-y-4 p-5"
              onKeyDownCapture={(event) => {
                if (
                  !canEditBody ||
                  event.key !== "Enter" ||
                  !(event.ctrlKey || event.metaKey) ||
                  event.nativeEvent.isComposing ||
                  !event.currentTarget.contains(event.target as Node)
                ) return;
                event.preventDefault();
                event.stopPropagation();
                event.currentTarget.requestSubmit();
              }}
              onSubmit={(event) => {
                event.preventDefault();
                saveMarker();
              }}
            >
              {canEditBody ? (
                <MarkerNoteEditor
                  label="Note"
                  text={infoDialog.explanation}
                  format={infoDialog.format}
                  references={markerReferences}
                  numbers={markerNumbers}
                  matcher={matcher}
                  onChange={(explanation, format) => {
                    setMarkerError("");
                    setInfoDialog({ ...infoDialog, explanation, format });
                  }}
                />
              ) : (
                <MarkerNotePreview text={infoDialog.explanation} format={infoDialog.format} numbers={markerNumbers} />
              )}
              {(markerError || editor.state.doc !== infoDialog.doc) && (
                <p role="alert">{markerError || "The article changed. Close this dialog and reopen the marker."}</p>
              )}
              <div className="flex justify-end gap-2">
                {canEditBody && infoDialog.range.from < infoDialog.range.to && (
                  <Button type="button" variant="ghost" disabled={editor.state.doc !== infoDialog.doc}
                    onClick={() => saveMarker(true)}>Remove marker</Button>
                )}
                <Button type="button" variant="ghost" onClick={() => setInfoDialog(null)}>
                  {canEditBody ? "Cancel" : "Close"}
                </Button>
                {canEditBody && (
                  <Button type="submit" aria-keyshortcuts="Control+Enter Meta+Enter"
                    disabled={!infoDialog.explanation.trim() || editor.state.doc !== infoDialog.doc}>
                    Save marker
                  </Button>
                )}
              </div>
            </form>
          </Modal>
        )}
        {termSearchOpen && (
          <TermSearchDialog
            initialSearch={resumed?.search ?? undefined}
            resumeFailed={resumeFailed}
            searchSnapshotRef={searchSnapshotRef}
            onClose={() => {
              setResumed(null);
              setTermSearchOpen(false);
              termPosition.current = null;
              editor.commands.focus();
            }}
            onInsert={(id, term) => {
              const pos = termPosition.current;
              if (canEditBody && pos !== null) {
                editor
                  .chain()
                  .focus()
                  .insertContentAt(pos, [
                    {
                      type: "text",
                      text: term,
                      marks: [
                        { type: "link", attrs: { href: `snomed:${id}` } },
                      ],
                    },
                    { type: "text", text: " " },
                  ])
                  .run();
              }
              termPosition.current = null;
              setResumed(null);
              setTermSearchOpen(false);
            }}
          />
        )}
        {/* Status bar */}
        <div className="bg-surface border-t border-border px-3 py-2 text-xs text-foreground-muted flex flex-wrap items-center justify-between gap-x-4 gap-y-1 shrink-0">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span>{wordCount} words</span>
            <span>{characterCount} characters</span>
            <span className="flex items-center gap-1">
              <MessageSquare className="w-3 h-3 text-amber-500" />
              {openCommentsCount} open comments
            </span>
          </div>

          <div className="min-w-0 break-words">
            <span>
              Signed in as{" "}
              <strong className="text-foreground font-medium">
                {normalizedUser.name}
              </strong>{" "}
              (@{normalizedUser.username})
            </span>
          </div>
        </div>
      </div>

      {/* Keep panel contents mounted so collapsing does not discard draft input. */}
      {isOverlayOpen && (
        <button
          type="button"
          tabIndex={-1}
          aria-label="Dismiss article details"
          onClick={closeSidebar}
          className="absolute inset-0 z-40 bg-black/30 [[data-md-color-scheme=leuko]_&]:bg-black/18"
        />
      )}
      <aside
        ref={sidebarRef}
        id="studio-article-sidebar"
        aria-label="Article details"
        hidden={!isSidebarOpen}
        className={`${isSidebarOpen ? "flex" : "hidden"} w-full max-w-96 xl:w-96 bg-surface flex-col shrink-0 min-h-0 border-l border-border absolute inset-y-0 right-0 z-50 shadow-xl xl:static xl:z-auto xl:shadow-none`}
        onKeyDown={(event) => {
          if (event.key === "Escape" && !event.defaultPrevented) {
            event.stopPropagation();
            closeSidebar();
          }
        }}
      >
        <div className="px-3 py-2 border-b border-border bg-background flex items-center justify-between shrink-0">
          <h2 className="text-sm font-semibold text-foreground">
            Article details
          </h2>
          <button
            ref={sidebarCloseRef}
            type="button"
            aria-label="Close article details"
            title="Close article details"
            onClick={closeSidebar}
            className="rounded-md p-2 text-foreground-muted hover:bg-surface hover:text-foreground"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        {/* Top segmented tab switch */}
        <div className="p-2 border-b border-border bg-background shrink-0">
          <div className="flex flex-wrap p-0.5 rounded-lg bg-surface border border-border w-full text-xs font-medium">
            <button
              type="button"
              onClick={() => setSidebarTab("metadata")}
              aria-pressed={sidebarTab === "metadata"}
              className={`flex-1 py-1.5 rounded-md transition flex items-center justify-center gap-1.5 ${
                sidebarTab === "metadata"
                  ? "bg-background text-foreground shadow-xs font-semibold"
                  : "text-foreground-muted hover:text-foreground"
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span>Metadata</span>
            </button>
            <button
              type="button"
              onClick={() => setSidebarTab("comments")}
              aria-pressed={sidebarTab === "comments"}
              className={`flex-1 py-1.5 rounded-md transition flex items-center justify-center gap-1.5 ${
                sidebarTab === "comments"
                  ? "bg-background text-foreground shadow-xs font-semibold"
                  : "text-foreground-muted hover:text-foreground"
              }`}
            >
              <MessageSquare className="w-3.5 h-3.5 text-amber-500" />
              <span>Comments</span>
              {openCommentsCount > 0 && (
                <span className="px-1.5 py-0.2 rounded-full bg-amber-700 text-white dark:bg-amber-300 dark:text-amber-950 text-[10px] font-bold">
                  {openCommentsCount}
                </span>
              )}
            </button>
            <button
              type="button"
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => {
                citationRange.current = {
                  from: editor.state.selection.from,
                  to: editor.state.selection.to,
                };
                setEditingCitationIds(null);
                setSidebarTab("references");
              }}
              className={`flex-1 py-1.5 rounded-md transition flex items-center justify-center gap-1.5 ${sidebarTab === "references" ? "bg-background text-foreground shadow-xs font-semibold" : "text-foreground-muted hover:text-foreground"}`}
              aria-pressed={sidebarTab === "references"}
            >
              <BookOpen className="w-3.5 h-3.5" />
              <span>References</span>
            </button>
          </div>
        </div>

        {/* Comments stream */}
        {sidebarTab === "comments" ? (
          <fieldset
            disabled={commentsBusy}
            className="flex-1 overflow-hidden min-w-0 min-h-0"
          >
            <CommentsSidebar
              threads={comments}
              currentUser={normalizedUser}
              isEditor={isEditor}
              canAnnotate={workflow.canAnnotate}
              canReply={workflow.canReply}
              activeCommentId={activeCommentId}
              pendingComment={pendingComment}
              onSelectComment={handleSelectComment}
              onSubmitPendingComment={handleSubmitPendingComment}
              onCancelPendingComment={handleCancelPendingComment}
              onResolve={handleResolveComment}
              onReopen={handleReopenComment}
              onDelete={handleDeleteComment}
              onEdit={handleEditComment}
              onReply={handleAddReply}
              onDeleteReply={handleDeleteReply}
              onEditReply={handleEditReply}
            />
          </fieldset>
        ) : sidebarTab === "references" ? (
          <ReferencesPanel
            key={editingCitationIds?.join(";") ?? "insert"}
            value={frontmatter.references}
            groups={panelCitationGroups}
            editable={canEditBody}
            idInputRef={referenceIdInput}
            onChange={(value) => handleFrontmatterChange("references", value)}
            editingIds={editingCitationIds}
            onCancelEdit={() => setEditingCitationIds(null)}
            onInsert={(ids) => {
              if (!canEditBody) return;
              const view = markdownViewRef.current;
              if (view) {
                view.dispatch(view.state.replaceSelection(citationSyntax(ids)));
                if (!isNarrow) view.focus();
              } else {
                const range = citationRange.current ?? {
                  from: editor.state.selection.from,
                  to: editor.state.selection.to,
                };
                editor
                  .chain()
                  .focus()
                  .insertContentAt(range, { type: "citation", attrs: { ids } })
                  .run();
                citationRange.current = {
                  from: editor.state.selection.from,
                  to: editor.state.selection.to,
                };
              }
              setEditingCitationIds(null);
              if (isNarrow) setIsSidebarOpen(false);
            }}
          />
        ) : (
          /* Article frontmatter metadata */
          <fieldset
            disabled={editingLocked}
            className="p-4 divide-y divide-border overflow-y-auto overscroll-contain flex-1 min-w-0 min-h-0 text-sm"
          >
            <section className="space-y-3 py-4 first:pt-0 last:pb-0">
              <h3 className="text-sm font-semibold text-foreground">
                Article information
              </h3>
              <label className="block space-y-1 font-medium">
                Content type
                <select
                  className="block w-full rounded-md border border-border bg-background px-3 py-1.5 font-normal"
                  disabled={!canEditTitle || !!frontmatter.calculator}
                  value={frontmatter.content_type ?? "article"}
                  onChange={(event) => {
                    if (event.target.value === "calculator") handleFrontmatterChange("content_type", "calculator");
                    else setFrontmatter(previous => {
                      const next = { ...previous };
                      delete next.content_type;
                      return next;
                    });
                  }}
                >
                  <option value="article">Article</option>
                  <option value="calculator">Calculator</option>
                </select>
              </label>
              {frontmatter.content_type === "calculator" && (
                <p className="text-xs text-foreground-muted">
                  In Drafting, use Markdown → Advanced Markdown to add or remove the calculator definition.{" "}
                  <a className="underline" href="/guidelines/author-guideline#calculators" target="_blank" rel="noopener noreferrer">See example</a>
                </p>
              )}
              <div>
                <label
                  htmlFor="studio-article-title"
                  className="block text-sm font-medium text-foreground mb-1"
                >
                  Title
                </label>
                <input
                  id="studio-article-title"
                  type="text"
                  value={frontmatter.title || ""}
                  disabled={!canEditTitle}
                  onChange={(e) => changeTitle(e.target.value)}
                  className="w-full px-3 py-1.5 border border-border rounded-md bg-background text-foreground placeholder:text-foreground-muted shadow-xs focus:outline-none focus:ring-1 focus:ring-accent text-sm"
                  placeholder="Article title"
                />
              </div>

              <div>
                <div className="flex flex-wrap items-center justify-between gap-x-2 mb-1">
                  <label
                    htmlFor="studio-snomed-id"
                    className="text-sm font-medium text-foreground"
                  >
                    SNOMED Concept ID
                  </label>
                  <a
                    href="https://browser.ihtsdotools.org/"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-xs text-accent hover:underline"
                    aria-label="SNOMED Browser (opens in a new tab)"
                  >
                    SNOMED Browser{" "}
                    <ExternalLink className="w-3 h-3" aria-hidden="true" />
                  </a>
                </div>
                <div className="flex items-center space-x-2">
                  <input
                    id="studio-snomed-id"
                    type="text"
                    value={frontmatter.snomed_id || ""}
                    disabled={!canEditContent || isSuggesting}
                    onChange={(e) => {
                      setSnomedCandidates([]);
                      handleFrontmatterChange("snomed_id", e.target.value);
                    }}
                    className="flex-1 min-w-0 px-3 py-1.5 border border-border rounded-md bg-background text-foreground placeholder:text-foreground-muted shadow-xs focus:outline-none focus:ring-1 focus:ring-accent text-sm"
                    placeholder="e.g. 123456789"
                  />
                  <button
                    type="button"
                    onClick={handleAutoSuggestSnomed}
                    disabled={!canEditContent || isSuggesting}
                    title="Auto-suggest SNOMED ID based on Title"
                    className="p-1.5 bg-surface text-foreground-muted rounded-md hover:bg-border transition disabled:opacity-50"
                  >
                    {isSuggesting ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Sparkles className="w-4 h-4" />
                    )}
                  </button>
                </div>
                {canEditContent && snomedCandidates.length > 1 && (
                  <div className="mt-2 space-y-2 text-sm">
                    <p>Select the intended SNOMED CT concept.</p>
                    <SnomedCandidateList
                      candidates={snomedCandidates}
                      onSelect={(candidate) => {
                        handleFrontmatterChange("snomed_id", candidate.id);
                        setSnomedCandidates([]);
                      }}
                    />
                  </div>
                )}
              </div>

              <div>
                <label className="block text-sm font-medium text-foreground mb-1">
                  Abstract
                </label>
                <textarea
                  value={frontmatter.abstract || ""}
                  disabled={!canEditContent}
                  onChange={(e) =>
                    handleFrontmatterChange("abstract", e.target.value)
                  }
                  className="w-full px-3 py-1.5 border border-border rounded-md bg-background text-foreground placeholder:text-foreground-muted shadow-xs focus:outline-none focus:ring-1 focus:ring-accent text-sm"
                  placeholder="Short list of key clinical points..."
                  rows={3}
                />
              </div>

              <div>
                <label
                  htmlFor="studio-ai-declaration"
                  className="block text-sm font-medium text-foreground mb-1"
                >
                  AI declaration
                </label>
                <SelectField id="studio-ai-declaration" value={aiAssistanceDeclaration(frontmatter)}
                  disabled={!canEditContent || diffMode}
                  onValueChange={(value) => handleFrontmatterChange("ai_assistance", value)}
                  options={aiAssistanceValues.map((value) => [value, aiAssistanceLabels[value]])} />
                <p className="mt-1 text-xs text-foreground-muted">
                  Declare AI contributions throughout article development before
                  submitting for review. Human authorship and independent review
                  are credited separately.
                </p>
              </div>
              <SynonymEditor
                values={articleSynonyms(frontmatter.synonyms)}
                disabled={!canEditContent || editingLocked}
                onChange={(values) =>
                  setFrontmatter((previous) => {
                    const next = { ...previous };
                    if (values.length) next.synonyms = values;
                    else delete next.synonyms;
                    return next;
                  })
                }
              />
              <details className="rounded-md border border-border p-3">
                <summary className="cursor-pointer font-semibold text-foreground">
                  Medical term links ({snomedMappings.length})
                </summary>
                <p className="mt-2 text-foreground-muted">
                  Connect medical terms to related articles and SNOMED CT
                  concepts. Link all eligible occurrences of a phrase or edit
                  selected occurrences directly in the article.
                </p>
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={handleAutoLink}
                    disabled={!canEditBody || isLinking}
                    className="px-2 py-1 rounded-md text-xs font-medium bg-purple-50 dark:bg-purple-950/40 text-purple-700 dark:text-purple-300 hover:bg-purple-100 dark:hover:bg-purple-900/50 border border-purple-200 dark:border-purple-800 disabled:opacity-50 transition flex items-center gap-1"
                    title="Automatically match medical terms in the article to SNOMED CT concepts"
                  >
                    {isLinking ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Sparkles className="w-3.5 h-3.5" />
                    )}
                    <span>Auto Link</span>
                  </button>
                  {canEditBody && (
                    <button
                      type="button"
                      disabled={isLinking}
                      onClick={() =>
                        setLinkDialog({ mapping: { phrase: "", adding: true } })
                      }
                      className="rounded-md border border-border px-2 py-1 text-xs font-medium hover:bg-border/60 disabled:opacity-50"
                    >
                      Add link to all occurrences
                    </button>
                  )}
                </div>
                <dl className="mt-2 space-y-2 break-words">
                  {snomedMappings.map(
                    ({ label, target, automatic, matchCase }) => (
                      <div key={JSON.stringify([automatic, label, target])}>
                        <dt className="flex items-center gap-1 font-medium text-foreground">
                          <span className="min-w-0 break-words">
                            {label || "SNOMED CT link"}
                          </span>
                          {automatic && canEditBody && (
                            <>
                              <button
                                type="button"
                                disabled={isLinking}
                                aria-label={`Correct mapping ${label}`}
                                title="Correct mapping"
                                onClick={() => openMappingCorrection(label)}
                                className="shrink-0 rounded p-1 text-foreground-muted hover:bg-border/60 hover:text-foreground disabled:opacity-50"
                              >
                                <Pencil
                                  className="h-3.5 w-3.5"
                                  aria-hidden="true"
                                />
                              </button>
                              <button
                                type="button"
                                disabled={isLinking}
                                aria-label={`Remove mapping ${label}`}
                                title="Remove mapping"
                                onClick={() => removeMapping(label)}
                                className="shrink-0 rounded p-1 text-foreground-muted hover:bg-border/60 hover:text-red-500 disabled:opacity-50"
                              >
                                <X className="h-3.5 w-3.5" aria-hidden="true" />
                              </button>
                            </>
                          )}
                        </dt>
                        <dd className="text-foreground-muted">{target}</dd>
                        <dd className="text-xs text-foreground-muted">
                          {automatic
                            ? `All occurrences · ${matchCase ? "Match case" : "Ignore case"}`
                            : "Selected occurrences"}
                        </dd>
                      </div>
                    ),
                  )}
                </dl>
              </details>
            </section>
            <section className="space-y-3 py-4 first:pt-0 last:pb-0">
              <h3 className="text-sm font-semibold text-foreground">
                Specialties
              </h3>
              <div className="flex flex-wrap gap-1 empty:hidden">
                <EditorialFolderLabels
                  labels={standaloneDivisions}
                  disabled={editingLocked}
                  onRemove={
                    canManageFolders
                      ? (division) =>
                          handleFrontmatterChange(
                            "editorial_division",
                            editorialFolderValues(
                              frontmatter.editorial_division,
                            ).filter((label) => label !== division),
                          )
                      : undefined
                  }
                />
                <EditorialFolderLabels
                  labels={editorialSections}
                  disabled={editingLocked}
                  onRemove={canManageFolders ? removeEditorialSection : undefined}
                />
              </div>
              {canManageFolders && (
                <EditorialFolderMenu
                  disabled={editingLocked}
                  onSelect={addEditorialFolder}
                />
              )}
            </section>
            <section className="space-y-3 py-4 first:pt-0 last:pb-0">
              <h3 className="text-sm font-semibold text-foreground">
                Assignments
              </h3>
              <UserAutocomplete
                {...contributorPicker}
                label="Active Author"
                requiredRole="author"
                value={frontmatter.active_author || ""}
                onChange={(val) =>
                  handleFrontmatterChange("active_author", val)
                }
                disabled={!isEditor || isSaving}
                placeholder="Search ThaiOML users"
              />
              <UserAutocomplete
                {...contributorPicker}
                label="Assigned Editor"
                value={frontmatter.assigned_editor || ""}
                onChange={(val) =>
                  handleFrontmatterChange("assigned_editor", val)
                }
                disabled={!isEditor || isSaving}
                placeholder="Search ThaiOML users"
              />
              <UserAutocomplete
                {...contributorPicker}
                label="Assigned Student Reviewers"
                requiredRole="student_reviewer"
                value={studentAssignments}
                onChange={(val) =>
                  handleFrontmatterChange("assigned_student_reviewers", val)
                }
                disabled={!isEditor || isSaving}
                multiple
                placeholder="Search ThaiOML users"
              />
              <UserAutocomplete
                {...contributorPicker}
                label="Assigned Reviewers"
                requiredRole="reviewer"
                value={professionalAssignments}
                onChange={(val) =>
                  handleFrontmatterChange("assigned_reviewers", val)
                }
                disabled={!isEditor || isSaving}
                multiple={true}
                placeholder="Search ThaiOML users"
              />
            </section>
            <section className="space-y-3 py-4 first:pt-0 last:pb-0">
              <h3 className="text-sm font-semibold text-foreground">
                Article credits
              </h3>
              {(["authors", "editors"] as const).map((field) => (
                <UserAutocomplete
                  key={field}
                  {...contributorPicker}
                  label={field === "authors" ? "Authors" : "Editors"}
                  value={contributorIds(frontmatter[field])}
                  lockedValues={contributorIds(savedDocument.data[field])}
                  onChange={(val) => handleFrontmatterChange(field, val)}
                  disabled={!isEditor || isSaving || (field === "authors" && !workflow.creditAuthors)}
                  multiple
                  placeholder="Search ThaiOML users"
                />
              ))}
              <UserAutocomplete
                {...contributorPicker}
                label="Student reviewers (current saved revision)"
                value={contributorIds(frontmatter.student_reviewers)}
                multiple
                disabled
              />
              <UserAutocomplete
                {...contributorPicker}
                label="Reviewers (current saved revision)"
                value={contributorIds(frontmatter.reviewers)}
                multiple
                disabled
              />
              {hasUnsavedChanges && (
                <p className="text-xs text-foreground-muted">
                  Credits are for the saved revision. Save changes to update
                  them.
                </p>
              )}
            </section>
            <section className="space-y-3 py-4 first:pt-0 last:pb-0">
              <h3 className="text-sm font-semibold text-foreground">
                Review and publication
              </h3>
              <dl className="space-y-2">
                {publication && (
                  <>
                    <div>
                      <dt className="font-semibold">
                        Published version (deployed library)
                      </dt>
                      <dd>{publication.version}</dd>
                    </div>
                    <div>
                      <dt className="font-semibold">First published</dt>
                      <dd>{publication.first_published}</dd>
                    </div>
                    <div>
                      <dt className="font-semibold">
                        Last published content modification
                      </dt>
                      <dd>{publication.last_modified}</dd>
                    </div>
                  </>
                )}
                <div>
                  <dt className="font-semibold">Last medical review</dt>
                  <dd>
                    {frontmatter.last_medical_review
                      ? String(frontmatter.last_medical_review)
                      : "None"}
                  </dd>
                </div>
              </dl>
              {isEditor && isStaged && publishedSha && (
                <div className="space-y-2">
                  <button
                    type="button"
                    disabled={!canRejectRevision}
                    onClick={() => setRejectConfirmation(true)}
                    className="w-full rounded-md border border-red-600 px-3 py-2 text-sm font-semibold text-red-600 disabled:opacity-50"
                  >
                    Reject revision
                  </button>
                  <p className="text-xs text-foreground-muted">
                    {hasUnsavedChanges
                      ? "Save or undo your unsaved edits before rejecting the revision."
                      : "Remove the proposed revision and keep the published article."}
                  </p>
                </div>
              )}
              <details className="rounded-md border border-border p-3">
                <summary className="cursor-pointer font-semibold text-foreground">
                  Review history (
                  {Array.isArray(frontmatter.review_history)
                    ? frontmatter.review_history.length
                    : 0}
                  )
                </summary>
                <ul className="mt-2 space-y-2">
                  {(Array.isArray(frontmatter.review_history)
                    ? (frontmatter.review_history as ReviewRecord[])
                    : []
                  ).map((record, index) => (
                    <li
                      key={`${record.revision}-${record.kind}-${record.reviewer}-${index}`}
                      className="border-b border-border pb-2"
                    >
                      <div className="font-medium">
                        {[
                          contributorLabel(record.reviewer),
                          record.kind === "student" ? "Student review" : "Formal review",
                          reviewQualificationLabel(record.qualifications),
                        ].filter(Boolean).join(" · ")}
                      </div>
                      <div>
                        {record.reviewed_at} · Recorded by{" "}
                        {contributorLabel(record.recorded_by)}
                      </div>
                      <div className="text-foreground-muted break-all">
                        Revision: {record.revision}
                      </div>
                    </li>
                  ))}
                </ul>
              </details>
            </section>
            <section className="space-y-3 py-4 first:pt-0 last:pb-0">
              <h3 className="text-sm font-semibold text-foreground">
                Editor shortcuts
              </h3>
              <ul className="list-disc pl-4 space-y-1 text-xs text-foreground-muted">
                <li>
                  <kbd className="bg-border px-1 rounded">Ctrl+Alt+M</kbd> Add
                  comment to selection
                </li>
                <li>
                  Type <code className="bg-border px-1 rounded">/term</code> to
                  lookup SNOMED CT terms
                </li>
                <li>
                  Type <code className="bg-border px-1 rounded">/ref</code> to
                  add a reference or{" "}
                  <code className="bg-border px-1 rounded">@</code> followed by
                  its ID to insert a citation.
                </li>
                <li>
                  Use <b>Auto Link</b> for automatic entity linking
                </li>
              </ul>
            </section>
          </fieldset>
        )}
      </aside>
      {shortcutsOpen && (
        <KeyboardShortcutsDialog
          apple={appleShortcuts}
          rich={richMode && canEditBody}
          markdown={rawMode && !previewMode && !diffMode && canEditBody}
          annotate={canCommentOnSelection}
          reply={!diffMode && !previewMode && workflow.canReply}
          save={canSave && !articleSaveBusy}
          onClose={() => setShortcutsOpen(false)}
        />
      )}
      {publicationOverride !== null && (
        <PublishArticleDialog
          publishing={isSaving}
          article={savedDocument}
          onClose={() => setPublicationOverride(null)}
          onConfirm={authorContribution => {
            void handleSave(undefined, { override: publicationOverride, authorContribution });
          }}
        />
      )}
      {rejectConfirmation && (
        <MessageDialog
          title="Reject revision?"
          message="This removes the saved proposed revision and its private image uploads from Studio. The published article is unchanged. The rejected revision remains in Git history."
          confirmLabel="Reject revision"
          onClose={() => setRejectConfirmation(false)}
          onConfirm={handleRejectRevision}
        />
      )}
      {messageDialog && (
        <MessageDialog
          title={messageDialog.title}
          message={messageDialog.message}
          onClose={() => {
            setMessageDialog(null);
            if (messageDialog.closeEditor) {
              window.close();
              // Directly opened tabs may not be script-closable.
              if (!window.closed) router.push("/studio");
            }
          }}
        />
      )}
      {linkDialog && (
        <LinkDialog
          initialSearch={resumed?.search ?? undefined}
          resumeFailed={resumeFailed}
          initialDialog={resumed?.dialog ?? undefined}
          searchSnapshotRef={searchSnapshotRef}
          dialogSnapshotRef={dialogSnapshotRef}
          inline={linkDialog.inline && {
            initialUrl: linkDialog.inline.initialUrl,
            selectedText: linkDialog.inline.selectedText,
            onSave: handleSaveLink,
            onInsertConcept: handleInsertConceptLink,
            onRemove: handleRemoveLinkFromDialog,
          }}
          mapping={mappingDialog && {
            phrase: mappingDialog.phrase,
            onChange: mappingDialog.adding
              ? (phrase) => updateLinkMapping({ phrase })
              : undefined,
            matchCase,
            onMatchCaseChange: (matchCase) => updateLinkMapping({ matchCase }),
            current: currentMapping && {
              id: currentMapping.id,
              term: currentMapping.label,
            },
            error: mappingExists
              ? `A link already exists for “${mappingExists}” with overlapping capitalization. Edit that link or adjust Match case.`
              : undefined,
            onSave: handleSaveMapping,
          }}
          onClose={closeLinkDialog}
        />
      )}
    </div>
  );
}
