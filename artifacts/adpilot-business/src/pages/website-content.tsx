import { useEffect, useMemo, useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { zodResolver } from '@hookform/resolvers/zod';
import { useQueryClient } from '@tanstack/react-query';
import {
  AlertCircle, Archive, ArrowRight, Check, Clock3, ExternalLink, Globe2,
  Image as ImageIcon, LoaderCircle, RefreshCw, Save, ShieldCheck, Sparkles,
} from 'lucide-react';
import {
  getGetAdpilotWebsiteSourceQueryKey,
  getListAdpilotCreativesQueryKey,
  useApproveAdpilotCreativeImage,
  useArchiveAdpilotCreative,
  useGenerateAdpilotWebsiteDraft,
  useGetAdpilotWebsiteSource,
  useGetCsrfToken,
  useListAdpilotCreatives,
  useSaveAdpilotWebsiteSource,
  useUpdateAdpilotCreative,
} from '@workspace/api-client-react';
import type { Creative, CreativeEditInput, WebsiteSourceInput } from '@workspace/api-client-react';
import { toApprovedAiCreative, type ApprovedAiCreative } from '@/lib/creative-handoff';
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';

const settingsSchema = z.object({
  websiteUrl: z.string().trim().url('Enter a valid website address.').refine((value) => value.startsWith('https://'), 'Use a secure HTTPS website address.').max(2048),
  dailyEnabled: z.boolean(),
  timezone: z.string().min(1, 'Choose a timezone.').max(80),
  dailyTime: z.string().regex(/^([01][0-9]|2[0-3]):[0-5][0-9]$/, 'Choose a valid time.'),
  permissionConfirmed: z.boolean().refine(Boolean, 'Confirm that you have permission to use this website.'),
  costAcknowledged: z.boolean().refine(Boolean, 'Acknowledge provider usage charges before saving.'),
});
type SettingsForm = z.infer<typeof settingsSchema>;

const blankSettings: SettingsForm = {
  websiteUrl: '', dailyEnabled: true, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
  dailyTime: '08:30', permissionConfirmed: false, costAcknowledged: false,
};
const csrfHeaders = (csrf?: string): Record<string, string> => csrf ? { 'X-CSRF-Token': csrf } : {};
const errorText = (error: unknown, fallback: string) => error instanceof Error && error.message ? error.message : fallback;
const editableStatuses = ['ready'];

function useCreativeSettings(creative: Creative | undefined) {
  const [draft, setDraft] = useState({ headline: '', facebook: '', instagram: '', hashtags: '', altText: '' });
  useEffect(() => {
    if (!creative) return;
    setDraft({
      headline: creative.content?.headline ?? '',
      facebook: creative.content?.facebook ?? '',
      instagram: creative.content?.instagram ?? '',
      hashtags: creative.content?.hashtags ?? '',
      altText: creative.content?.altText ?? '',
    });
  }, [
    creative?.id,
    creative?.content?.headline,
    creative?.content?.facebook,
    creative?.content?.instagram,
    creative?.content?.hashtags,
    creative?.content?.altText,
  ]);
  return [draft, setDraft] as const;
}

export default function WebsiteContentPage({ onApproved }: { onApproved: (draft: ApprovedAiCreative) => void }) {
  const queryClient = useQueryClient();
  const csrf = useGetCsrfToken({ request: { credentials: 'include' } });
  const source = useGetAdpilotWebsiteSource({ request: { credentials: 'include' }, query: { queryKey: getGetAdpilotWebsiteSourceQueryKey() } });
  const creatives = useListAdpilotCreatives({
    request: { credentials: 'include' },
    query: {
      queryKey: getListAdpilotCreativesQueryKey(),
      refetchInterval: (query) => {
        const list = query.state.data?.creatives ?? [];
        return list.some((draft) => draft.status === 'queued' || draft.status === 'generating') ? 4000 : false;
      },
    },
  });
  const secureRequest = { credentials: 'include' as const, headers: csrfHeaders(csrf.data?.csrf) };
  const saveSource = useSaveAdpilotWebsiteSource({ request: secureRequest });
  const generateDraft = useGenerateAdpilotWebsiteDraft({ request: secureRequest });
  const updateCreative = useUpdateAdpilotCreative({ request: secureRequest });
  const archiveCreative = useArchiveAdpilotCreative({ request: secureRequest });
  const approveImage = useApproveAdpilotCreativeImage({ request: secureRequest });
  const form = useForm<SettingsForm>({ resolver: zodResolver(settingsSchema), defaultValues: blankSettings, mode: 'onSubmit' });
  const [permission, setPermission] = useState(false);
  const [costOk, setCostOk] = useState(false);
  const [imageRights, setImageRights] = useState(false);
  const [approvedAssets, setApprovedAssets] = useState<Record<string, string>>({});
  const [notice, setNotice] = useState('');
  const [pageError, setPageError] = useState('');
  const [selectedId, setSelectedId] = useState('');

  useEffect(() => {
    const value = source.data?.websiteSource;
    if (!value) return;
    form.reset({ ...value, permissionConfirmed: false, costAcknowledged: false });
    setPermission(false);
    setCostOk(false);
  }, [source.data?.websiteSource?.updatedAt]);

  const allCreatives = creatives.data?.creatives ?? [];
  const websiteDrafts = useMemo(
    () => allCreatives.filter((item) => item.content?.websiteUrl && item.status !== 'archived')
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()),
    [allCreatives],
  );
  const selected = websiteDrafts.find((item) => item.id === selectedId) ?? websiteDrafts[0];
  const [draft, setDraft] = useCreativeSettings(selected);
  const busyGeneration = websiteDrafts.some((item) => item.status === 'queued' || item.status === 'generating');
  const storedAssetId = selected?.content?.assetId;
  const imageAlreadyApproved = Boolean(selected && approvedAssets[selected.id]) || (typeof storedAssetId === 'string' && storedAssetId.length > 0);
  const assetId = (selected && approvedAssets[selected.id]) || (typeof storedAssetId === 'string' ? storedAssetId : '');
  const canEdit = Boolean(selected && editableStatuses.includes(selected.status));
  const canMoveToPlanner = Boolean(
    selected &&
    selected.status === 'ready' &&
    (draft.instagram.trim() || draft.facebook.trim()),
  );
  const pending = saveSource.isPending || generateDraft.isPending || updateCreative.isPending || archiveCreative.isPending || approveImage.isPending;

  const invalidateCreatives = () => queryClient.invalidateQueries({ queryKey: getListAdpilotCreativesQueryKey() });
  const saveSettings = form.handleSubmit((values) => {
    setNotice(''); setPageError('');
    const payload: WebsiteSourceInput = { ...values, permissionConfirmed: permission, costAcknowledged: costOk };
    saveSource.mutate({ data: payload }, {
      onSuccess: async () => {
        await queryClient.invalidateQueries({ queryKey: getGetAdpilotWebsiteSourceQueryKey() });
        setNotice('Website source and daily schedule saved.');
        setPermission(false); setCostOk(false);
        form.setValue('permissionConfirmed', false); form.setValue('costAcknowledged', false);
      },
      onError: (error) => setPageError(errorText(error, 'Settings could not be saved. Please try again.')),
    });
  });

  function generate() {
    setNotice(''); setPageError('');
    if (!source.data?.websiteSource) {
      setPageError('Save a website source before generating a draft.');
      return;
    }
    generateDraft.mutate(undefined, {
      onSuccess: async (created) => {
        await invalidateCreatives();
        setSelectedId(created.id);
        setNotice(created.status === 'queued' || created.status === 'generating' ? 'Your website draft is in progress.' : 'A new website draft is ready to review.');
      },
      onError: (error) => setPageError(errorText(error, 'Draft generation could not start. Please try again.')),
    });
  }

  function saveCopy() {
    if (!selected || !canEdit) return;
    setNotice(''); setPageError('');
    const data: CreativeEditInput = {
      headline: draft.headline.trim(), facebook: draft.facebook.trim(), instagram: draft.instagram.trim(),
      hashtags: draft.hashtags.trim(), altText: draft.altText.trim(),
    };
    updateCreative.mutate({ id: selected.id, data }, {
      onSuccess: async () => { await invalidateCreatives(); setNotice('Draft copy saved.'); },
      onError: (error) => setPageError(errorText(error, 'Copy could not be saved.')),
    });
  }

  function archive() {
    if (!selected || !window.confirm('Archive this website draft? It will be removed from your active review list.')) return;
    setNotice(''); setPageError('');
    archiveCreative.mutate({ id: selected.id }, {
      onSuccess: async () => { await invalidateCreatives(); setSelectedId(''); setNotice('Draft archived.'); },
      onError: (error) => setPageError(errorText(error, 'Draft could not be archived.')),
    });
  }

  function approve() {
    if (!selected || !imageRights || !csrf.data?.csrf) return;
    setNotice(''); setPageError('');
    approveImage.mutate({ id: selected.id, data: { rightsConfirmed: true } }, {
      onSuccess: async (asset) => {
        await invalidateCreatives();
        setApprovedAssets((assets) => ({ ...assets, [selected.id]: asset.id }));
        setNotice(`Image approved and added to this business’s library as “${asset.title}”.`);
        setImageRights(false);
      },
      onError: (error) => setPageError(errorText(error, 'Image approval could not be completed.')),
    });
  }

  function sendToPlanner() {
    if (!selected || !canMoveToPlanner) {
      setPageError('Wait until the website text is ready before moving it into the planner.');
      return;
    }
    setPageError(''); setNotice('');
    onApproved(toApprovedAiCreative(draft, assetId || undefined));
  }

  if (source.isLoading || creatives.isLoading) return (
    <section className="apw-page apw-page-enter" data-testid="page-website-studio-loading" aria-label="Loading website studio">
      <div className="studio-skeleton-head" /><div className="studio-skeleton-grid"><i /><i /></div><div className="studio-skeleton-panel" />
    </section>
  );
  if (source.isError || creatives.isError) return (
    <section className="apw-page" data-testid="page-website-studio-error">
      <div className="apw-heading"><div><div className="apw-eyebrow"><span />Website content</div><h1>Your studio is almost ready.</h1><p>We couldn’t load the business website workspace.</p></div></div>
      <div className="studio-alert studio-alert-error" role="alert"><AlertCircle size={17} />{errorText(source.error ?? creatives.error, 'The workspace could not be loaded.')}</div>
      <button className="apw-button apw-button-secondary" onClick={() => { void source.refetch(); void creatives.refetch(); }} data-testid="button-retry-studio"><RefreshCw size={14} />Try again</button>
    </section>
  );

  return (
    <section className="apw-page apw-page-enter website-studio" data-testid="page-website-studio">
      <div className="apw-heading studio-heading">
        <div>
          <div className="apw-eyebrow"><span />BUSINESS CREATIVE STUDIO · DAILY WEBSITE DRAFTS</div>
          <h1>Turn your website into<br className="studio-title-break" /> tomorrow’s conversation.</h1>
          <p>One useful social text draft each day, built from your own website and kept in your hands until you choose what happens next.</p>
        </div>
        <div className="studio-status-plate"><span className={source.data?.websiteSource?.dailyEnabled ? 'is-on' : ''} /><div><strong>{source.data?.websiteSource?.dailyEnabled ? 'Daily drafts on' : 'Daily drafts paused'}</strong><small>{source.data?.websiteSource?.dailyEnabled ? `Next at ${source.data.websiteSource.dailyTime} · ${source.data.websiteSource.timezone}` : 'Your source stays saved'}</small></div></div>
      </div>

      {(notice || pageError) && <div className={`studio-alert ${pageError ? 'studio-alert-error' : ''}`} role={pageError ? 'alert' : 'status'} data-testid={pageError ? 'status-studio-error' : 'status-studio-notice'}>
        {pageError ? <AlertCircle size={16} /> : <Check size={16} />}<span>{pageError || notice}</span><button onClick={() => { setNotice(''); setPageError(''); }} aria-label="Dismiss message" data-testid="button-dismiss-studio-message">×</button>
      </div>}

      <div className="studio-layout">
        <main className="studio-main">
          <section className="apw-panel studio-source-panel" data-testid="section-website-source">
            <div className="apw-panel-head">
              <div><div className="apw-overline">01 / YOUR SOURCE</div><h2>Set the daily starting point.</h2></div>
              <span className="studio-panel-mark"><Globe2 size={16} /> BUSINESS-OWNED</span>
            </div>
            <Form {...form}>
              <form onSubmit={saveSettings} className="studio-form">
                <FormField control={form.control} name="websiteUrl" render={({ field }) => <FormItem className="studio-url-field">
                  <FormLabel>Business website</FormLabel><FormControl><div className="studio-url-input"><Globe2 size={16} /><Input {...field} type="url" placeholder="https://yourbusiness.com" data-testid="input-website-url" /></div></FormControl><p className="studio-field-hint">Use one HTTPS website you own or have permission to use.</p><FormMessage />
                </FormItem>} />
                <div className="studio-schedule-row">
                  <FormField control={form.control} name="dailyTime" render={({ field }) => <FormItem><FormLabel><Clock3 size={13} /> Daily generation time</FormLabel><FormControl><Input {...field} type="time" data-testid="input-daily-time" /></FormControl><FormMessage /></FormItem>} />
                  <FormField control={form.control} name="timezone" render={({ field }) => <FormItem><FormLabel>Timezone</FormLabel><Select onValueChange={field.onChange} value={field.value}><FormControl><SelectTrigger data-testid="select-daily-timezone"><SelectValue placeholder="Choose timezone" /></SelectTrigger></FormControl><SelectContent>
                    {[...new Set([Intl.DateTimeFormat().resolvedOptions().timeZone, 'UTC', 'America/Los_Angeles', 'America/Denver', 'America/Chicago', 'America/New_York', 'Europe/London', 'Europe/Paris', 'Asia/Tokyo', 'Australia/Sydney'])].map((zone) => <SelectItem key={zone} value={zone}>{zone.replaceAll('_', ' ')}</SelectItem>)}
                  </SelectContent></Select><FormMessage /></FormItem>} />
                  <FormField control={form.control} name="dailyEnabled" render={({ field }) => <FormItem className="studio-toggle-card"><div className="studio-toggle-copy"><FormLabel>Daily generation</FormLabel><small>Prepare one draft every day</small></div><FormControl><Checkbox checked={field.value} onCheckedChange={field.onChange} data-testid="checkbox-daily-enabled" /></FormControl></FormItem>} />
                </div>
                <div className="studio-confirmation-grid">
                  <FormField control={form.control} name="permissionConfirmed" render={({ field }) => <FormItem className="studio-confirm-row"><FormControl><Checkbox checked={permission} onCheckedChange={(value) => { setPermission(Boolean(value)); field.onChange(Boolean(value)); }} data-testid="checkbox-website-permission" /></FormControl><div><FormLabel>I own this website or have permission to use its content for my business.</FormLabel><FormMessage /></div></FormItem>} />
                  <FormField control={form.control} name="costAcknowledged" render={({ field }) => <FormItem className="studio-confirm-row"><FormControl><Checkbox checked={costOk} onCheckedChange={(value) => { setCostOk(Boolean(value)); field.onChange(Boolean(value)); }} data-testid="checkbox-cost-acknowledged" /></FormControl><div><FormLabel>I understand provider usage may incur charges.</FormLabel><FormMessage /></div></FormItem>} />
                </div>
                <div className="studio-form-foot">
                  <p><ShieldCheck size={14} /> Save is only enabled after both confirmations.</p>
                  <button className="apw-button apw-button-primary" type="submit" disabled={saveSource.isPending || !csrf.data?.csrf} data-testid="button-save-website">
                    {saveSource.isPending ? <LoaderCircle className="animate-spin" size={14} /> : <Save size={14} />}{saveSource.isPending ? 'Saving settings' : 'Save website settings'}
                  </button>
                </div>
                {csrf.isError && <div className="studio-inline-error" role="alert">Secure save is not ready. <button type="button" onClick={() => void csrf.refetch()} data-testid="button-retry-studio-csrf">Retry security check</button></div>}
              </form>
            </Form>
          </section>

          <section className="studio-review-section" data-testid="section-daily-review">
            <div className="studio-review-header">
              <div><div className="apw-overline">02 / REVIEW BEFORE YOU MOVE</div><h2>Today’s working draft<span>.</span></h2><p>Generated content stays a draft until you review it and explicitly move it into the planner.</p></div>
              <button className="apw-button apw-button-secondary" onClick={generate} disabled={!source.data?.websiteSource || busyGeneration || generateDraft.isPending || !csrf.data?.csrf} data-testid="button-generate-website-draft">
                {busyGeneration || generateDraft.isPending ? <LoaderCircle className="animate-spin" size={14} /> : <Sparkles size={14} />}{busyGeneration || generateDraft.isPending ? 'Preparing draft' : 'Generate a draft'}
              </button>
            </div>
            {busyGeneration && <div className="studio-progress" role="status" data-testid="status-generation-pending"><span className="studio-pulse" /><div><strong>Your daily draft is taking shape.</strong><small>We’re checking the source and preparing post copy and hashtags. This view updates automatically.</small></div><span className="studio-progress-track"><i /></span></div>}
            {!websiteDrafts.length ? (
                 <div className="studio-empty apw-panel" data-testid="empty-website-drafts">
                <div className="studio-empty-art"><span /><span /><span /><Globe2 size={22} /></div><div className="studio-empty-copy"><div className="apw-overline">NOTHING TO REVIEW YET</div><h3>Start with what your business already knows.</h3><p>Save a website above, then ask AdPilot to make the first daily text draft. It will appear here for your review.</p></div>
              </div>
            ) : (
              <div className="studio-workbench">
                <div className="studio-draft-list" aria-label="Website drafts">
                  {websiteDrafts.map((item, index) => <button key={item.id} className={`studio-draft-row ${item.id === selected?.id ? 'is-selected' : ''}`} onClick={() => { setSelectedId(item.id); setImageRights(false); }} data-testid={`button-select-draft-${item.id}`}>
                    <span className="studio-draft-index">{String(index + 1).padStart(2, '0')}</span><span className="studio-draft-row-copy"><strong>{item.content?.headline || 'Untitled website draft'}</strong><small>{formatDate(item.createdAt)} · {item.content?.sourceTitle || item.content?.websiteUrl || 'Website source'}</small></span><span className={`studio-state studio-state-${item.status}`}>{item.status.replaceAll('_', ' ')}</span>
                  </button>)}
                </div>
                {selected && <article className="studio-draft-card" data-testid={`card-website-draft-${selected.id}`}>
                  <div className="studio-draft-card-head"><div><span className="studio-state studio-state-ready"><i />{selected.status.replaceAll('_', ' ')}</span><time>{formatDate(selected.createdAt)}</time></div><button className="studio-icon-button" onClick={archive} disabled={archiveCreative.isPending} aria-label="Archive this draft" title="Archive draft" data-testid={`button-archive-draft-${selected.id}`}>{archiveCreative.isPending ? <LoaderCircle className="animate-spin" size={15} /> : <Archive size={15} />}</button></div>
                  {selected.error && <div className="studio-alert studio-alert-error" role="alert" data-testid={`status-draft-error-${selected.id}`}><AlertCircle size={15} />{selected.error}</div>}
                  <div className="studio-draft-source"><span>FROM YOUR WEBSITE</span><a href={selected.content?.sourceUrl || selected.content?.websiteUrl || '#'} target="_blank" rel="noreferrer" data-testid={`link-draft-source-${selected.id}`}>{selected.content?.sourceTitle || selected.content?.websiteUrl || 'Source details'}<ExternalLink size={12} /></a>{selected.content?.sourceExcerpt && <p>{selected.content.sourceExcerpt}</p>}</div>
                  <label className="studio-edit-label">Post headline<input value={draft.headline} onChange={(event) => setDraft((value) => ({ ...value, headline: event.target.value }))} maxLength={75} disabled={!canEdit} data-testid={`input-draft-headline-${selected.id}`} /></label>
                  <div className="studio-copy-grid">
                    <label className="studio-edit-label">Facebook copy<textarea rows={6} value={draft.facebook} onChange={(event) => setDraft((value) => ({ ...value, facebook: event.target.value }))} maxLength={1800} disabled={!canEdit} data-testid={`input-draft-facebook-${selected.id}`} /></label>
                    <label className="studio-edit-label">Instagram copy<textarea rows={6} value={draft.instagram} onChange={(event) => setDraft((value) => ({ ...value, instagram: event.target.value }))} maxLength={2200} disabled={!canEdit} data-testid={`input-draft-instagram-${selected.id}`} /></label>
                  </div>
                  <label className="studio-edit-label">Hashtags<textarea rows={2} value={draft.hashtags} onChange={(event) => setDraft((value) => ({ ...value, hashtags: event.target.value }))} maxLength={1000} disabled={!canEdit} data-testid={`input-draft-hashtags-${selected.id}`} /></label>
                   {selected.imageUrl && <label className="studio-edit-label">Image description<textarea rows={2} value={draft.altText} onChange={(event) => setDraft((value) => ({ ...value, altText: event.target.value }))} maxLength={1000} disabled={!canEdit} data-testid={`input-draft-alt-text-${selected.id}`} /></label>}
                  {selected.imageUrl && <div className="studio-image-review"><div className="studio-image-frame"><img src={selected.imageUrl} alt={draft.altText || 'Generated draft artwork'} data-testid={`img-draft-artwork-${selected.id}`} /></div><div className="studio-image-copy"><div className="apw-overline">03 / IMAGE REVIEW</div><h3>Check the artwork before it joins your library.</h3><p>Confirm the generated image is suitable for this business and its intended use. Review the image before approving.</p>{!assetId && !imageAlreadyApproved ? <><label className="studio-rights-confirm"><input type="checkbox" checked={imageRights} onChange={(event) => setImageRights(event.target.checked)} data-testid={`checkbox-image-rights-${selected.id}`} /><span>I have reviewed this image and confirm I have the rights needed to use it for this business.</span></label><button className="apw-button apw-button-secondary" onClick={approve} disabled={!imageRights || approveImage.isPending || !csrf.data?.csrf} data-testid={`button-approve-image-${selected.id}`}>{approveImage.isPending ? <LoaderCircle className="animate-spin" size={14} /> : <Check size={14} />}{approveImage.isPending ? 'Approving image' : 'Approve image for library'}</button></> : <div className="studio-approved-tag" data-testid={`status-image-approved-${selected.id}`}><Check size={14} /> Image approved for the business library</div>}</div></div>}
                  <div className="studio-draft-actions">
                    <button className="apw-button apw-button-secondary" onClick={saveCopy} disabled={!canEdit || updateCreative.isPending} data-testid={`button-save-copy-${selected.id}`}>{updateCreative.isPending ? <LoaderCircle className="animate-spin" size={14} /> : <Save size={14} />}{updateCreative.isPending ? 'Saving copy' : 'Save copy edits'}</button>
                     <button className="apw-button apw-button-primary" onClick={sendToPlanner} disabled={!canMoveToPlanner} data-testid={`button-move-to-planner-${selected.id}`}>Review in planner <ArrowRight size={14} /></button>
                  </div>
                   {!assetId && <p className="studio-handoff-hint"><ImageIcon size={13} /> Website drafts now generate text only. Choose or upload a photo in the planner before scheduling.</p>}
                </article>}
              </div>
            )}
          </section>
        </main>
        <aside className="studio-aside">
           <section className="studio-method-card">
            <div className="studio-method-orbit" /><div className="apw-overline">A CLEAR, HUMAN CHECKPOINT</div><h2>Useful ideas.<br />Your call.</h2>
            <ol><li><span>01</span><div><strong>Website first</strong><small>Only your saved business-owned source informs drafts.</small></div></li><li><span>02</span><div><strong>Review the copy</strong><small>Edit the generated post text and hashtags.</small></div></li><li><span>03</span><div><strong>Planner, by choice</strong><small>Choose a photo before scheduling. Nothing publishes without your next step.</small></div></li></ol>
          </section>
          <section className="studio-provider-note" data-testid="text-provider-disclosure"><Sparkles size={16} /><div><strong>How generation works</strong><p>OpenRouter generates post text and hashtags and bills usage to your OpenRouter account. Image generation is paused for website drafts.</p><p>Generated work stays a draft until you review it and explicitly move it into the planner.</p></div></section>
          <div className="studio-source-meta"><span>BUSINESS SOURCE</span><strong>{source.data?.websiteSource?.websiteUrl || 'No website saved'}</strong>{source.data?.websiteSource?.updatedAt && <small>Updated {formatDate(source.data.websiteSource.updatedAt)}</small>}</div>
        </aside>
      </div>
      {pending && <span className="sr-only" role="status" data-testid="status-studio-saving">Saving changes</span>}
    </section>
  );
}

function formatDate(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? 'Recently' : new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: 'numeric' }).format(date);
}
