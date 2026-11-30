import { useEffect, useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import {
  Form, FormControl, FormDescription, FormField, FormItem, FormLabel, FormMessage,
} from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import {
  ArrowRight, Check, ChevronDown, ExternalLink, FileText, Globe2, LoaderCircle,
  Plus, RefreshCw, Search, ShieldCheck, Sparkles,
} from 'lucide-react';
import {
  getGetDashboardSummaryQueryKey,
  getListBusinessesQueryKey,
  getListCampaignsQueryKey,
  useCreateBusiness,
  useCreateCampaign,
  useGetCsrfToken,
  useListBusinesses,
  useListCampaigns,
} from '@workspace/api-client-react';
import type { BusinessInput, BusinessList, CampaignInput, CampaignList } from '@workspace/api-client-react';

const businessSchema = z.object({
  name: z.string().trim().min(2, 'Enter at least 2 characters.').max(160),
  websiteUrl: z.string().trim().url('Enter a valid website address.')
    .refine((value) => value.startsWith('https://'), 'Use a secure HTTPS website address.')
    .max(2048),
});
const campaignSchema = z.object({
  title: z.string().trim().min(2, 'Enter a title with at least 2 characters.').max(180),
  caption: z.string().max(10000),
  hashtags: z.string().max(2000),
});
type CampaignFormValues = z.infer<typeof campaignSchema>;

const errorMessage = (error: unknown, fallback: string) =>
  error instanceof Error && error.message ? error.message : fallback;

function displayDate(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? 'Recently'
    : new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric', year: 'numeric' }).format(date);
}

export default function CampaignsPage() {
  const queryClient = useQueryClient();
  const csrf = useGetCsrfToken({ request: { credentials: 'include' } });
  const businesses = useListBusinesses({ request: { credentials: 'include' } });
  const [selectedBusinessId, setSelectedBusinessId] = useState<number | null>(null);
  const [createBusinessOpen, setCreateBusinessOpen] = useState(false);
  const [createCampaignOpen, setCreateCampaignOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [notice, setNotice] = useState('');
  const [businessError, setBusinessError] = useState('');
  const [campaignError, setCampaignError] = useState('');
  const businessForm = useForm<BusinessInput>({
    resolver: zodResolver(businessSchema),
    defaultValues: { name: '', websiteUrl: '' },
  });
  const campaignForm = useForm<CampaignFormValues>({
    resolver: zodResolver(campaignSchema),
    defaultValues: { title: '', caption: '', hashtags: '' },
  });
  const csrfHeaders: Record<string, string> = csrf.data?.csrf
    ? { 'X-CSRF-Token': csrf.data.csrf }
    : {};
  const secureRequest = {
    credentials: 'include' as const,
    headers: csrfHeaders,
  };
  const createBusiness = useCreateBusiness({ request: secureRequest });
  const createCampaign = useCreateCampaign({ request: secureRequest });
  const businessList = businesses.data?.businesses ?? [];

  useEffect(() => {
    if (!businessList.length) {
      setSelectedBusinessId(null);
      return;
    }
    if (!businessList.some((business) => business.id === selectedBusinessId)) {
      setSelectedBusinessId((businessList.find((business) => business.isDefault) ?? businessList[0]).id);
    }
  }, [businessList, selectedBusinessId]);

  const selectedBusiness = businessList.find((business) => business.id === selectedBusinessId);
  const campaignQueryKey = getListCampaignsQueryKey({ businessId: selectedBusiness?.id ?? 0 });
  const campaignList = useListCampaigns(
    { businessId: selectedBusiness?.id ?? 0 },
    {
      request: { credentials: 'include' },
      query: { enabled: Boolean(selectedBusiness), queryKey: campaignQueryKey },
    },
  );
  const campaigns = campaignList.data?.campaigns ?? [];
  const filteredCampaigns = useMemo(() => {
    const term = search.trim().toLocaleLowerCase();
    return campaigns.filter((campaign) =>
      !term || [campaign.title, campaign.caption, campaign.hashtags]
        .some((part) => part?.toLocaleLowerCase().includes(term)),
    );
  }, [campaigns, search]);

  function submitBusiness(values: BusinessInput) {
    setBusinessError('');
    setNotice('');
    createBusiness.mutate({ data: values }, {
      onSuccess: async (business) => {
        queryClient.setQueryData<BusinessList>(getListBusinessesQueryKey(), (old) => ({
          businesses: [...(old?.businesses ?? []).filter((item) => item.id !== business.id), business],
        }));
        await queryClient.invalidateQueries({ queryKey: getListBusinessesQueryKey() });
        businessForm.reset();
        setSelectedBusinessId(business.id);
        setCreateBusinessOpen(false);
        setNotice(`${business.name} is ready for campaign drafts.`);
      },
      onError: (error) => setBusinessError(errorMessage(error, 'This business could not be added. Try again.')),
    });
  }

  function submitCampaign(values: CampaignFormValues) {
    if (!selectedBusiness) return;
    setCampaignError('');
    setNotice('');
    const input: CampaignInput = {
      businessId: selectedBusiness.id,
      title: values.title.trim(),
      caption: values.caption.trim(),
      hashtags: values.hashtags.trim(),
    };
    createCampaign.mutate({ data: input }, {
      onSuccess: async (campaign) => {
        const key = getListCampaignsQueryKey({ businessId: selectedBusiness.id });
        queryClient.setQueryData<CampaignList>(key, (old) => ({
          campaigns: [campaign, ...(old?.campaigns ?? []).filter((item) => item.id !== campaign.id)],
        }));
        await queryClient.invalidateQueries({ queryKey: key });
        if (selectedBusiness.isDefault) {
          await queryClient.invalidateQueries({ queryKey: getGetDashboardSummaryQueryKey() });
        }
        campaignForm.reset();
        setCreateCampaignOpen(false);
        setNotice(`“${campaign.title}” saved to ${selectedBusiness.name}.`);
      },
      onError: (error) => setCampaignError(errorMessage(error, 'This draft could not be saved. Try again.')),
    });
  }

  function toggleBusinessForm() {
    setBusinessError('');
    if (createBusinessOpen) businessForm.reset();
    setCreateBusinessOpen((open) => !open);
  }

  function openCampaignForm() {
    campaignForm.reset();
    setCampaignError('');
    setCreateCampaignOpen(true);
  }

  if (businesses.isLoading) {
    return <div className="apw-page campaign-page" aria-label="Loading businesses" data-testid="loading-businesses">
      <div className="campaign-skeleton-head" /><div className="campaign-skeleton-context" /><div className="campaign-skeleton-row" /><div className="campaign-skeleton-row" />
    </div>;
  }

  if (businesses.isError) {
    return <div className="apw-page campaign-page">
      <div className="campaign-page-heading"><div className="apw-eyebrow"><span />Your working drafts</div><h1>Campaigns, gathered.</h1></div>
      <div className="campaign-error" role="alert" data-testid="status-businesses-error">
        <strong>Your businesses didn’t load.</strong><p>{errorMessage(businesses.error, 'We could not retrieve your business profiles.')}</p>
        <button className="apw-button apw-button-secondary" onClick={() => void businesses.refetch()} data-testid="button-retry-businesses"><RefreshCw size={14} />Try again</button>
      </div>
    </div>;
  }

  const selectedDraftCount = campaigns.filter((campaign) => campaign.status === 'draft').length;

  return (
    <div className="apw-page campaign-page" data-testid="page-campaigns">
      <header className="campaign-page-heading">
        <div>
          <div className="apw-eyebrow"><span />Your working drafts</div>
          <h1>Campaigns, gathered.</h1>
          <p>Keep each brand’s website and social ideas together, then shape the next post at your own pace.</p>
        </div>
        <button className="apw-button apw-button-primary campaign-new-button" onClick={openCampaignForm} disabled={!selectedBusiness} data-testid="button-new-campaign">
          <Plus size={16} />New campaign draft
        </button>
      </header>

      {notice && <div className="campaign-notice" role="status" data-testid="status-campaign-success"><Check size={15} />{notice}</div>}

      <section className="campaign-business-panel" aria-label="Selected business" data-testid="panel-selected-business">
        <div className="campaign-business-main">
          <div className="campaign-business-icon"><Globe2 size={19} /></div>
          <div className="campaign-business-details">
            <label htmlFor="campaign-business-select" className="campaign-field-kicker">WORKING BUSINESS</label>
            <div className="campaign-business-select-wrap">
              <select id="campaign-business-select" value={selectedBusiness?.id ?? ''} onChange={(event) => { setSelectedBusinessId(Number(event.target.value)); setSearch(''); setNotice(''); }} data-testid="select-business">
                {businessList.map((business) => <option key={business.id} value={business.id}>{business.name}{business.isDefault ? ' · Default' : ''}</option>)}
              </select>
              <ChevronDown size={15} aria-hidden="true" />
            </div>
            <p data-testid="text-selected-business">{selectedBusiness?.isDefault ? 'Default business' : 'Business profile'} <span>·</span> {selectedBusiness?.name}</p>
          </div>
          {selectedBusiness?.isDefault && <span className="campaign-default-mark" data-testid="badge-default-business"><Check size={12} />DEFAULT</span>}
        </div>
        <div className="campaign-business-website">
          <span className="campaign-field-kicker">WEBSITE CONTEXT</span>
          {selectedBusiness?.websiteUrl ? (
            <a href={selectedBusiness.websiteUrl} target="_blank" rel="noreferrer" data-testid="link-business-website">
              {selectedBusiness.websiteUrl.replace(/^https?:\/\//, '').replace(/\/$/, '')}<ExternalLink size={13} />
            </a>
          ) : <span className="campaign-no-website" data-testid="text-no-business-website">No website added</span>}
        </div>
        <button className="campaign-add-business" onClick={toggleBusinessForm} disabled={createBusiness.isPending} aria-expanded={createBusinessOpen} data-testid="button-add-business">
          {createBusinessOpen ? 'Close' : <><Plus size={15} />Add business</>}
        </button>
      </section>

      {createBusinessOpen && <section className="campaign-inline-form campaign-add-business-form" aria-labelledby="business-form-title" data-testid="form-add-business">
        <div className="campaign-form-intro"><span className="campaign-form-index">01</span><div><h2 id="business-form-title">Add a business profile</h2><p>Its public website stays attached to this brand’s workspace.</p></div></div>
        <Form {...businessForm}>
        <form onSubmit={businessForm.handleSubmit(submitBusiness)} className="campaign-business-form">
          <FormField control={businessForm.control} name="name" render={({ field }) => <FormItem className="campaign-label">
            <FormLabel>Business name</FormLabel><FormControl><Input {...field} required maxLength={160} placeholder="Northline Studio" className="campaign-input" data-testid="input-business-name" /></FormControl><FormMessage />
          </FormItem>} />
          <FormField control={businessForm.control} name="websiteUrl" render={({ field }) => <FormItem className="campaign-label">
            <FormLabel>Public website</FormLabel><FormControl><Input {...field} type="url" required maxLength={2048} placeholder="https://northline.example" className="campaign-input" data-testid="input-business-website" /></FormControl><FormDescription className="campaign-hint">Secure HTTPS address only.</FormDescription><FormMessage />
          </FormItem>} />
          {businessError && <div className="campaign-form-error" role="alert" data-testid="status-business-create-error">{businessError}</div>}
          {csrf.isError && <div className="campaign-form-error campaign-csrf-error" role="alert" data-testid="status-business-csrf-error">Secure save could not be prepared. <button type="button" onClick={() => void csrf.refetch()} data-testid="button-retry-business-csrf">Retry</button></div>}
          <button type="submit" disabled={createBusiness.isPending || !csrf.data?.csrf} className="apw-button apw-button-primary campaign-form-submit" data-testid="button-save-business">
            {createBusiness.isPending ? <LoaderCircle size={15} className="animate-spin" /> : <Plus size={15} />}Add business
          </button>
        </form>
        </Form>
      </section>}

      {!businessList.length ? (
        <section className="campaign-first-business" data-testid="empty-businesses">
          <div className="campaign-empty-mark"><Globe2 size={22} /></div>
          <span className="campaign-field-kicker">YOUR BUSINESS SHELF</span>
          <h2>Start with the business behind the idea.</h2>
          <p>Add a name and its public website. Campaign drafts will then stay neatly attached to that profile.</p>
          <button onClick={() => setCreateBusinessOpen(true)} className="apw-button apw-button-primary" data-testid="button-create-first-business"><Plus size={15} />Add your first business</button>
        </section>
      ) : (
        <>
          <div className="campaign-workspace-bar">
            <div className="campaign-workspace-title"><div className="campaign-overline">THE WORKING TABLE</div><h2>Drafts for {selectedBusiness?.name}</h2></div>
            <div className="campaign-workspace-meta"><span><strong data-testid="text-campaign-total">{campaigns.length}</strong> {campaigns.length === 1 ? 'item' : 'items'}</span><i /><span><strong data-testid="text-draft-count">{selectedDraftCount}</strong> in draft</span></div>
          </div>

          <div className="campaign-list-tools">
            <p>Ideas saved under this business only.</p>
            <label className="campaign-search"><Search size={15} /><span className="sr-only">Search this business’s campaigns</span><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Find a campaign" data-testid="input-search-campaigns" /></label>
          </div>

          {campaignList.isLoading ? <div className="campaign-list-loading" aria-label="Loading campaign drafts" data-testid="loading-campaigns"><i /><i /><i /></div>
            : campaignList.isError ? <div className="campaign-error campaign-list-error" role="alert" data-testid="status-campaigns-error">
              <strong>Drafts didn’t come through.</strong><p>{errorMessage(campaignList.error, 'We could not load this business’s campaigns.')}</p>
              <button className="apw-button apw-button-secondary" onClick={() => void campaignList.refetch()} data-testid="button-retry-campaigns"><RefreshCw size={14} />Try again</button>
            </div>
            : filteredCampaigns.length ? <section className="campaign-draft-list" aria-label="Campaign drafts" data-testid="list-campaigns">
              {filteredCampaigns.map((campaign, index) => <article key={campaign.id} className="campaign-draft-card" data-testid={`row-campaign-${campaign.id}`}>
                <div className="campaign-draft-index">{String(index + 1).padStart(2, '0')}</div>
                <div className="campaign-draft-copy">
                  <div className="campaign-draft-title-row"><h3 data-testid={`text-campaign-title-${campaign.id}`}>{campaign.title}</h3><span className={`campaign-status campaign-status-${campaign.status}`} data-testid={`status-campaign-${campaign.id}`}>{campaign.status}</span></div>
                  <p>{campaign.caption || 'No caption written yet.'}</p>
                  {campaign.hashtags && <div className="campaign-hashtags" data-testid={`text-campaign-hashtags-${campaign.id}`}>{campaign.hashtags}</div>}
                </div>
                <time className="campaign-created-date" dateTime={campaign.createdAt} data-testid={`text-campaign-date-${campaign.id}`}>{displayDate(campaign.createdAt)}</time>
              </article>)}
            </section> : campaigns.length ? <div className="campaign-empty-search" data-testid="empty-search-results"><Search size={18} /><strong>No drafts match that phrase.</strong><span>Try a title, caption or hashtag from this business.</span></div>
              : <section className="campaign-empty-drafts" data-testid="empty-campaigns">
                <div className="campaign-empty-mark"><FileText size={21} /></div>
                <span className="campaign-field-kicker">A CLEAR PAGE TO BEGIN</span>
                <h2>Nothing drafted for this business yet.</h2>
                <p>Start with the core thought. The website above stays close by while you write.</p>
                <button onClick={openCampaignForm} className="apw-button apw-button-primary" data-testid="button-empty-create-campaign"><Plus size={15} />Create a draft</button>
              </section>}

          <div className="campaign-footnote"><ShieldCheck size={15} /><span>Saved as a draft. Nothing is scheduled or published from this page.</span></div>
        </>
      )}

      {createCampaignOpen && selectedBusiness && <div className="campaign-modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget && !createCampaign.isPending) setCreateCampaignOpen(false); }} data-testid="dialog-create-campaign">
        <section className="campaign-modal" role="dialog" aria-modal="true" aria-labelledby="campaign-form-title">
          <button type="button" className="campaign-modal-close" aria-label="Close draft form" onClick={() => setCreateCampaignOpen(false)} disabled={createCampaign.isPending} data-testid="button-close-campaign"><span aria-hidden="true">×</span></button>
          <div className="campaign-modal-kicker"><Sparkles size={14} />CAMPAIGN DRAFT / {selectedBusiness.name.toUpperCase()}</div>
          <h2 id="campaign-form-title">Start with the idea.</h2>
          <p className="campaign-modal-description">A useful first pass is enough. Refine the words whenever you’re ready.</p>
          <div className="campaign-modal-context"><Globe2 size={14} /><span>{selectedBusiness.websiteUrl ?? 'No website attached to this business'}</span></div>
          <Form {...campaignForm}>
          <form onSubmit={campaignForm.handleSubmit(submitCampaign)} className="campaign-compose-form">
            <FormField control={campaignForm.control} name="title" render={({ field }) => <FormItem className="campaign-label">
              <FormLabel>Campaign title</FormLabel><FormControl><Input {...field} required maxLength={180} autoFocus placeholder="What are you sharing?" className="campaign-input" data-testid="input-campaign-title" /></FormControl><FormMessage />
            </FormItem>} />
            <FormField control={campaignForm.control} name="caption" render={({ field }) => <FormItem className="campaign-label">
              <FormLabel>Caption</FormLabel><FormControl><textarea {...field} maxLength={10000} rows={5} placeholder="Write a thought worth sharing…" className="campaign-input campaign-textarea" data-testid="input-campaign-caption" /></FormControl><FormMessage />
            </FormItem>} />
            <FormField control={campaignForm.control} name="hashtags" render={({ field }) => <FormItem className="campaign-label">
              <FormLabel>Hashtags <span className="campaign-hint-inline">Optional</span></FormLabel><FormControl><Input {...field} maxLength={2000} placeholder="#yourbrand #news" className="campaign-input" data-testid="input-campaign-hashtags" /></FormControl><FormMessage />
            </FormItem>} />
            {campaignError && <div className="campaign-form-error" role="alert" data-testid="status-create-error">{campaignError}</div>}
            {csrf.isError && <div className="campaign-form-error campaign-csrf-error" role="alert" data-testid="status-create-csrf-error">Secure save could not be prepared. <button type="button" onClick={() => void csrf.refetch()} data-testid="button-retry-create-csrf">Retry</button></div>}
            <div className="campaign-modal-actions">
              <span>Saved to <strong>{selectedBusiness.name}</strong></span>
              <button type="submit" disabled={createCampaign.isPending || !csrf.data?.csrf} className="apw-button apw-button-primary" data-testid="button-save-campaign">
                {createCampaign.isPending ? <LoaderCircle size={15} className="animate-spin" /> : <ArrowRight size={15} />}{createCampaign.isPending ? 'Saving draft' : 'Save draft'}
              </button>
            </div>
          </form>
          </Form>
        </section>
      </div>}
    </div>
  );
}
