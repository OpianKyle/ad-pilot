import { useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  ArrowRight,
  ExternalLink,
  FileImage,
  RefreshCw,
  Search,
  Sparkles,
} from 'lucide-react';
import {
  getListAdpilotCreativesQueryKey,
  useListAdpilotCreatives,
} from '@workspace/api-client-react';
import type { Creative } from '@workspace/api-client-react';
import { Link } from 'wouter';
import { toApprovedAiCreative, type ApprovedAiCreative } from '@/lib/creative-handoff';

type CreativeStatus = 'all' | 'queued' | 'generating' | 'ready' | 'failed' | 'needs_attention' | 'archived';

const filters: { value: CreativeStatus; label: string }[] = [
  { value: 'all', label: 'All ads' },
  { value: 'ready', label: 'Ready' },
  { value: 'queued', label: 'Queued' },
  { value: 'generating', label: 'Generating' },
  { value: 'failed', label: 'Failed' },
  { value: 'needs_attention', label: 'Needs attention' },
  { value: 'archived', label: 'Archived' },
];

function displayDate(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? 'Date unavailable'
    : new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: 'numeric' }).format(date);
}

function captionFor(creative: Creative) {
  return creative.content?.instagram?.trim() || creative.content?.facebook?.trim() || '';
}

export default function AdLibraryPage({
  onMoveToPlanner,
}: {
  onMoveToPlanner: (draft: ApprovedAiCreative) => void;
}) {
  const queryClient = useQueryClient();
  const [filter, setFilter] = useState<CreativeStatus>('all');
  const [search, setSearch] = useState('');
  const creatives = useListAdpilotCreatives({
    request: { credentials: 'include' },
    query: {
      queryKey: getListAdpilotCreativesQueryKey(),
      refetchInterval: (query) => {
        const items = query.state.data?.creatives ?? [];
        return items.some((item) => item.status === 'queued' || item.status === 'generating')
          ? 4000
          : false;
      },
    },
  });

  const visibleCreatives = useMemo(() => {
    const needle = search.trim().toLocaleLowerCase();
    return (creatives.data?.creatives ?? []).filter((creative) => {
      const content = creative.content;
      const matchesFilter = filter === 'all' || creative.status === filter;
      const matchesSearch = !needle || [
        content?.headline,
        content?.facebook,
        content?.instagram,
        content?.hashtags,
        content?.sourceTitle,
        content?.websiteUrl,
      ].some((value) => value?.toLocaleLowerCase().includes(needle));
      return matchesFilter && matchesSearch;
    });
  }, [creatives.data?.creatives, filter, search]);

  function moveToPlanner(creative: Creative) {
    const content = creative.content;
    if (!content || creative.status !== 'ready' || !captionFor(creative)) return;
    onMoveToPlanner(toApprovedAiCreative(content, content.assetId));
  }

  if (creatives.isLoading) {
    return (
      <section className="apw-page apw-page-enter" data-testid="page-ad-library-loading" aria-label="Loading ad library">
        <div className="apw-skeleton-line apw-skeleton-kicker" />
        <div className="apw-skeleton-line apw-skeleton-title" />
        <div className="apw-skeleton-panel" />
      </section>
    );
  }

  if (creatives.isError) {
    return (
      <section className="apw-page apw-page-enter" data-testid="page-ad-library-error">
        <div className="apw-heading">
          <div>
            <div className="apw-eyebrow"><span />WORKSPACE LIBRARY</div>
            <h1>Ad library.</h1>
          <p>Website and AI-generated ads are saved here for review.</p>
          </div>
        </div>
        <div className="studio-alert studio-alert-error" role="alert">
          The ad library could not be loaded.
        </div>
        <button
          className="apw-button apw-button-secondary"
          onClick={() => void queryClient.invalidateQueries({ queryKey: getListAdpilotCreativesQueryKey() })}
          data-testid="button-retry-ad-library"
        >
          <RefreshCw size={14} /> Try again
        </button>
      </section>
    );
  }

  const total = creatives.data?.creatives.length ?? 0;

  return (
    <section className="apw-page apw-page-enter" data-testid="page-ad-library">
      <div className="apw-heading">
        <div>
          <div className="apw-eyebrow"><span />WORKSPACE LIBRARY</div>
          <h1>Ad library.</h1>
          <p>Website and AI-generated ads, collected in one place. Review the copy before moving a draft into the planner.</p>
        </div>
        <Link href="/studio" className="apw-button apw-button-primary" data-testid="link-ad-library-new-draft">
          <Sparkles size={15} /> Generate a draft
        </Link>
      </div>

      <div className="apw-panel mt-6 p-4 md:p-5">
        <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <label className="relative block w-full md:max-w-sm">
            <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[#858b8b]" />
            <input
              className="apw-input w-full pl-9"
              type="search"
              placeholder="Search headlines, copy, or hashtags"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              data-testid="input-ad-library-search"
            />
          </label>
          <div className="flex items-center gap-2">
            <label className="sr-only" htmlFor="ad-library-filter">Filter ads</label>
            <select
              id="ad-library-filter"
              className="apw-filter"
              value={filter}
              onChange={(event) => setFilter(event.target.value as CreativeStatus)}
              data-testid="select-ad-library-filter"
            >
              {filters.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
            </select>
            <span className="text-xs text-[#72777b]" data-testid="text-ad-library-count">{total} saved</span>
          </div>
        </div>
      </div>

      {visibleCreatives.length ? (
        <div className="mt-5 grid gap-4 xl:grid-cols-2">
          {visibleCreatives.map((creative) => {
            const content = creative.content;
            const caption = captionFor(creative);
            const canMove = creative.status === 'ready' && Boolean(caption);
            const sourceUrl = content?.sourceUrl || content?.websiteUrl;
            const title = content?.headline || content?.sourceTitle || 'Untitled ad draft';
            return (
              <article className="apw-panel overflow-hidden" key={creative.id} data-testid={`card-ad-library-${creative.id}`}>
                <div className="flex min-h-40 items-center justify-center bg-[#eeeadd] p-6">
                  {creative.imageUrl ? (
                    <img
                      src={creative.imageUrl}
                      alt={content?.altText || title}
                      className="max-h-64 max-w-full rounded-lg object-contain"
                      data-testid={`img-ad-library-${creative.id}`}
                    />
                  ) : (
                    <div className="flex flex-col items-center gap-2 text-[#7b817c]">
                      <FileImage size={25} strokeWidth={1.5} />
                      <span className="text-xs font-medium">Text draft · no image</span>
                    </div>
                  )}
                </div>
                <div className="p-5">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-[#898676]">
                        {content?.directionLabel || 'Generated ad'}
                      </p>
                      <h2 className="mt-1 break-words text-lg font-semibold text-[#28323a]">{title}</h2>
                      <p className="mt-1 text-xs text-[#777c7d]">{displayDate(creative.createdAt)}</p>
                    </div>
                    <span className={`studio-state studio-state-${creative.status}`}>
                      {creative.status.replaceAll('_', ' ')}
                    </span>
                  </div>

                  {sourceUrl && (
                    <a
                      className="mt-4 inline-flex max-w-full items-center gap-1.5 truncate text-xs font-medium text-[#68785f] hover:underline"
                      href={sourceUrl}
                      target="_blank"
                      rel="noreferrer"
                    >
                      <span className="truncate">{content?.sourceTitle || content?.websiteUrl || sourceUrl}</span>
                      <ExternalLink size={12} />
                    </a>
                  )}

                  {caption && <p className="mt-4 whitespace-pre-wrap text-sm leading-6 text-[#464f50]">{caption}</p>}
                  {content?.hashtags && <p className="mt-3 break-words text-xs leading-5 text-[#74806c]">{content.hashtags}</p>}
                  {creative.error && <p className="mt-3 text-sm text-[#a13f35]" role="alert">{creative.error}</p>}

                  <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-[#e6e3da] pt-4">
                    <span className="text-[11px] text-[#858b8b]">
                      {content?.websiteUrl ? 'Saved from your website' : 'Saved from creative studio'}
                    </span>
                    <button
                      className="apw-button apw-button-secondary"
                      onClick={() => moveToPlanner(creative)}
                      disabled={!canMove}
                      data-testid={`button-ad-library-planner-${creative.id}`}
                    >
                      Review in planner <ArrowRight size={14} />
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      ) : (
        <div className="apw-panel mt-5 flex flex-col items-start gap-3 p-8" data-testid="empty-ad-library">
          <div className="apw-overline">{total ? 'NO MATCHES' : 'NOTHING SAVED YET'}</div>
          <h2 className="text-xl font-semibold text-[#28323a]">{total ? 'Try another search or filter.' : 'Your generated ads will show up here.'}</h2>
          <p className="max-w-xl text-sm leading-6 text-[#72777b]">
            {total
              ? 'Change your search or choose a different status to see more drafts.'
              : 'Generate an ad from the creative studio or website source and it will be saved to this library automatically.'}
          </p>
          {!total && <Link href="/studio" className="apw-button apw-button-primary"><Sparkles size={14} /> Generate your first draft</Link>}
        </div>
      )}
    </section>
  );
}
