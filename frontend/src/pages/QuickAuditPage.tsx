import React, { useState } from 'react';
import { useI18n } from '../i18n';
import { GaugeChart } from '../components/GaugeChart';
import { supabase } from '../lib/supabase';
import { FullAuditResult, resolveCannibalization, resolveTopFix, executeSiteCrawl } from '../lib/siteCrawler';
import { exportStandaloneHTMLReport, exportReportCSV, exportAllPagesCSV } from '../lib/reportExporter';
import { TablePagination } from '../components/TablePagination';
import { saveLead, getLeadsCount } from '../lib/leadTracker';
import { safeSetStorageItem } from '../lib/storageHelper';
import {
  Sparkles,
  Globe,
  FileCode,
  CheckCircle,
  AlertTriangle,
  Info,
  ExternalLink,
  Layers,
  Loader2,
  FileText,
  TrendingUp,
  Mail,
  Download,
  Printer,
  ChevronDown,
  Users,
  User,
} from 'lucide-react';

interface QuickAuditPageProps {
  onNavigateToSiteReport?: () => void;
  onNavigateToIssues?: () => void;
  onNavigateToPages?: () => void;
  onSaveAsProject?: (project: any) => void;
  activeProject?: any;
}

export const QuickAuditPage: React.FC<QuickAuditPageProps> = ({
  onNavigateToSiteReport,
  onNavigateToIssues,
  onNavigateToPages,
  activeProject,
}) => {
  const { t, locale, dir } = useI18n();
  const isAr = locale !== 'en';

  const [rootUrl, setRootUrl] = useState(activeProject?.root_url || '');
  const [sitemapUrl, setSitemapUrl] = useState(activeProject?.sitemap_url || '');
  const [recipientEmail, setRecipientEmail] = useState(activeProject?.recipient_email || '');
  const [recipientName, setRecipientName] = useState('');
  const [subscriberCount, setSubscriberCount] = useState<number>(() => getLeadsCount());
  const [emailError, setEmailError] = useState('');
  const [isAuditing, setIsAuditing] = useState(false);
  const [progressMsg, setProgressMsg] = useState('');
  const [progressPercent, setProgressPercent] = useState<number>(0);
  const [activeSection, setActiveSection] = useState<'all' | 'cannibalization' | 'status' | 'schema'>('all');
  const [sitemapNotice, setSitemapNotice] = useState<string>('');
  const [auditResult, setAuditResult] = useState<FullAuditResult | null>(() => {
    try {
      const saved = localStorage.getItem('seo_gps_report_quick');
      const savedPages = localStorage.getItem('seo_gps_pages_quick');
      const savedIssues = localStorage.getItem('seo_gps_issues_quick');
      if (saved && savedPages) {
        const report = JSON.parse(saved);
        const pages = JSON.parse(savedPages);
        const issues = savedIssues ? JSON.parse(savedIssues) : [];
        return {
          success: true,
          domain: report.domain,
          rootUrl: report.root_url,
          summary: report.summary,
          pages,
          issues,
          cannibalization: report.section_cannibalization?.clusters || [],
          siteReport: report,
        };
      }
    } catch (e) {}
    return null;
  });

  const [emailStatus, setEmailStatus] = useState<string>('');
  const [tablePage, setTablePage] = useState<number>(1);
  const [tablePageSize, setTablePageSize] = useState<number>(25);

  const handleRunFullAudit = async (e: React.FormEvent) => {
    e.preventDefault();
    setEmailError('');
    setSitemapNotice('');
    setEmailStatus('');

    // Mandatory URL validation
    let cleanRoot = rootUrl.trim();
    if (!cleanRoot) return;
    if (!cleanRoot.startsWith('http://') && !cleanRoot.startsWith('https://')) {
      cleanRoot = 'https://' + cleanRoot;
    }

    // Mandatory Email validation
    const cleanEmail = recipientEmail.trim();
    if (!cleanEmail || !cleanEmail.includes('@') || !cleanEmail.includes('.')) {
      setEmailError(t('quick_audit.email_required_error'));
      return;
    }

    setIsAuditing(true);
    setAuditResult(null);
    setProgressPercent(15);
    setProgressMsg(t('quick_audit.discovering_sitemap'));

    try {
      setProgressPercent(35);
      setProgressMsg(isAr ? 'جاري فحص خريطة الموقع والصفحات والمقالات...' : 'Crawling sitemap, pages, and blog posts...');

      let resultData: FullAuditResult | null = null;

      // 1. Try local dev crawler endpoint
      try {
        const res = await fetch('/api/quick-audit', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            rootUrl: cleanRoot,
            sitemapUrl: sitemapUrl.trim() || undefined,
            maxPages: 5000,
            targetYear: 2027,
            locale: isAr ? 'ar' : 'en',
          }),
        });
        if (res.ok) {
          resultData = await res.json();
        }
      } catch (err) {
        console.warn('Local /api/quick-audit not reachable, falling back to Supabase function...', err);
      }

      // 2. Fallback to Supabase Edge Function (Zero CORS, handles Angular / SPA / 2900+ pages)
      if (!resultData && supabase) {
        try {
          const { data, error } = await supabase.functions.invoke('quick-audit', {
            body: {
              rootUrl: cleanRoot,
              sitemapUrl: sitemapUrl.trim() || undefined,
              maxPages: 5000,
              targetYear: 2027,
              locale: isAr ? 'ar' : 'en',
            },
          });
          if (!error && data?.success) {
            resultData = data;
          }
        } catch (e) {}

        if (!resultData) {
          try {
            const { data, error } = await supabase.functions.invoke('send-audit-report', {
              body: {
                type: 'crawl_site',
                rootUrl: cleanRoot,
                sitemapUrl: sitemapUrl.trim() || undefined,
                maxPages: 5000,
                targetYear: 2027,
                locale: isAr ? 'ar' : 'en',
              },
            });
            if (!error && data?.success) {
              resultData = data;
            }
          } catch (e) {}
        }
      }

      // 3. Fallback to client-side in-browser crawler execution
      if (!resultData || !resultData.success) {
        setProgressMsg(isAr ? 'جاري الفحص المباشر عبر محرك الزحف...' : 'Executing in-browser site crawl...');
        resultData = await executeSiteCrawl({
          rootUrl: cleanRoot,
          sitemapUrl: sitemapUrl.trim() || undefined,
          maxPages: 5000,
          targetYear: 2027,
          locale: isAr ? 'ar' : 'en',
        });
      }

      if (!resultData || !resultData.success) {
        throw new Error(resultData?.error || 'Failed to complete site crawl');
      }

      setProgressPercent(85);
      setProgressMsg(t('quick_audit.analyzing_cannibalization'));

      setAuditResult(resultData);

      // Persist real audit data in LocalStorage safely (handles 2,000+ pages)
      safeSetStorageItem('seo_gps_report_quick', resultData.siteReport);
      safeSetStorageItem('seo_gps_pages_quick', resultData.pages);
      safeSetStorageItem('seo_gps_issues_quick', resultData.issues);

      if (activeProject?.id) {
        safeSetStorageItem(`seo_gps_report_${activeProject.id}`, resultData.siteReport);
        safeSetStorageItem(`seo_gps_pages_${activeProject.id}`, resultData.pages);
        safeSetStorageItem(`seo_gps_issues_${activeProject.id}`, resultData.issues);
      }

      // Mandatory Email delivery via Resend / Edge Function
      let sentEmail = false;
      let isSandboxBlocked = false;
      const cleanName = recipientName.trim() || cleanEmail.split('@')[0];

      // Save lead immediately
      try {
        await saveLead({
          name: cleanName,
          email: cleanEmail,
          domain: resultData.domain,
          source: 'quick_audit',
        });
        setSubscriberCount(getLeadsCount());
      } catch (leadErr) {
        console.warn('Could not save lead in quick audit:', leadErr);
      }

      try {
        const emailRes = await fetch('/api/send-email', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            recipient: cleanEmail,
            userName: cleanName,
            domain: resultData.domain,
            rootUrl: cleanRoot,
            healthScore: resultData.summary?.health_score ?? 100,
            pagesCount: resultData.summary?.total_crawled ?? (resultData.pages?.length || 0),
            criticalCount: resultData.summary?.critical_count ?? 0,
            warningCount: resultData.summary?.warning_count ?? 0,
            noticeCount: resultData.summary?.notice_count ?? 0,
            cannibalizationCount: resultData.cannibalization?.length ?? 0,
          }),
        });
        if (emailRes.ok) {
          const ed = await emailRes.json();
          if (ed.success) sentEmail = true;
        } else {
          const errData = await emailRes.json().catch(() => ({}));
          if (errData?.error && (errData.error.includes('resend.com/domains') || errData.error.includes('testing emails to your own email address'))) {
            isSandboxBlocked = true;
          }
        }
      } catch (err) {}

      if (!sentEmail && supabase) {
        try {
          const { data, error } = await supabase.functions.invoke('send-audit-report', {
            body: {
              type: 'audit_report',
              recipient: cleanEmail,
              userName: cleanName,
              domain: resultData.domain,
              rootUrl: cleanRoot,
              healthScore: resultData.summary?.health_score ?? 100,
              pagesCount: resultData.summary?.total_crawled ?? (resultData.pages?.length || 0),
              criticalCount: resultData.summary?.critical_count ?? 0,
              warningCount: resultData.summary?.warning_count ?? 0,
              noticeCount: resultData.summary?.notice_count ?? 0,
              cannibalizationCount: resultData.cannibalization?.length ?? 0,
            },
          });
          if (data?.isSandboxRestriction) {
            isSandboxBlocked = true;
          } else if (!error && data?.success && data?.delivered !== false) {
            sentEmail = true;
          }
        } catch (e) {}
      }

      if (sentEmail) {
        setEmailStatus(t('quick_audit.email_sent_success').replace('{email}', cleanEmail));
      } else if (isSandboxBlocked) {
        setEmailStatus(
          isAr
            ? `تم حفظ التقرير وتسجيل البريد (${cleanEmail}) لمراقبة الموقع! تنبيه: إرسال الإيميلات الخارجية يتطلب تفعيل دومين مخصص في Resend (resend.com/domains). يمكنك تحميل التقرير فوراً الآن عبر أزرار التحميل أدناه.`
            : `Report saved & email (${cleanEmail}) registered for monitoring! Note: Sending to external domains requires verifying your domain on Resend (resend.com/domains). You can download your report immediately below.`
        );
      } else {
        setEmailStatus(t('quick_audit.email_fallback_notice'));
      }

      setProgressPercent(100);
    } catch (err: any) {
      console.error('Audit execution error:', err);
      setSitemapNotice(
        isAr
          ? `تعذر فحص الموقع: ${err.message || 'تأكد من صحة الرابط وأن الموقع يعمل'}`
          : `Audit error: ${err.message || 'Check site URL and connectivity'}`
      );
    } finally {
      setIsAuditing(false);
      setProgressMsg('');
    }
  };

  const pages = auditResult?.pages || [];
  const cannibalization = auditResult?.cannibalization || [];
  const healthScore = auditResult?.summary?.health_score ?? null;

  return (
    <div className="space-y-6 max-w-6xl animate-in fade-in duration-300" dir={dir}>
      {/* Title */}
      <div>
        <div className="text-xs font-bold uppercase tracking-wider text-gold mb-1">
          {t('quick_audit.title')}
        </div>
        <h1 className="text-title-xl font-extrabold text-ink tracking-tight">
          {t('quick_audit.title')}
        </h1>
        <p className="text-body-sm text-ink-muted mt-1 leading-relaxed">
          {t('quick_audit.subtitle')}
        </p>
      </div>

      {/* Crawl Form */}
      <form onSubmit={handleRunFullAudit} className="editorial-card p-6 space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="block text-body-sm font-bold text-ink mb-1.5">
              {t('quick_audit.root_url')} <span className="text-severity-critical">*</span>
            </label>
            <div className="relative">
              <Globe className="w-4 h-4 text-ink-muted absolute left-3 top-1/2 -translate-y-1/2 rtl:left-auto rtl:right-3" />
              <input
                type="url"
                required
                placeholder="https://example.com"
                value={rootUrl}
                onChange={(e) => setRootUrl(e.target.value)}
                className="w-full pl-9 pr-4 py-2.5 rtl:pr-9 rtl:pl-4 bg-surface rounded-lg border border-surface-hairline text-body-md text-ink placeholder:text-ink-muted focus:outline-none focus:border-gold-border"
              />
            </div>
          </div>

          <div>
            <label className="block text-body-sm font-bold text-ink mb-1.5">
              {t('quick_audit.sitemap_url')}
            </label>
            <div className="relative">
              <FileCode className="w-4 h-4 text-ink-muted absolute left-3 top-1/2 -translate-y-1/2 rtl:left-auto rtl:right-3" />
              <input
                type="url"
                placeholder={isAr ? 'https://example.com/sitemap.xml (اختياري)' : 'https://example.com/sitemap.xml (optional)'}
                value={sitemapUrl}
                onChange={(e) => setSitemapUrl(e.target.value)}
                className="w-full pl-9 pr-4 py-2.5 rtl:pr-9 rtl:pl-4 bg-surface rounded-lg border border-surface-hairline text-body-md text-ink placeholder:text-ink-muted focus:outline-none focus:border-gold-border"
              />
            </div>
          </div>
        </div>

        {/* Mandatory Name & Email input for report delivery and site monitoring */}
        <div className="pt-3 border-t border-surface-hairline space-y-3">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div>
              <label className="block text-body-sm font-bold text-ink mb-1">
                {isAr ? 'الاسم الكامل' : 'Full Name'} <span className="text-severity-critical">*</span>
              </label>
              <div className="relative">
                <User className="w-4 h-4 text-gold absolute left-3 top-1/2 -translate-y-1/2 rtl:left-auto rtl:right-3" />
                <input
                  type="text"
                  required
                  placeholder={isAr ? 'اسمك أو اسم المؤسسة' : 'Your name or organization'}
                  value={recipientName}
                  onChange={(e) => setRecipientName(e.target.value)}
                  className="w-full pl-9 pr-4 py-2.5 rtl:pr-9 rtl:pl-4 bg-surface rounded-lg border border-surface-hairline text-body-sm text-ink placeholder:text-ink-muted focus:outline-none focus:ring-2 focus:ring-gold/30 focus:border-gold-border"
                />
              </div>
            </div>

            <div>
              <label className="block text-body-sm font-bold text-ink mb-1">
                {t('quick_audit.mandatory_email_label')} <span className="text-severity-critical">*</span>
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-gold absolute left-3 top-1/2 -translate-y-1/2 rtl:left-auto rtl:right-3" />
                <input
                  type="email"
                  required
                  placeholder={t('quick_audit.email_placeholder')}
                  value={recipientEmail}
                  onChange={(e) => {
                    setRecipientEmail(e.target.value);
                    if (emailError) setEmailError('');
                  }}
                  className={`w-full pl-9 pr-4 py-2.5 rtl:pr-9 rtl:pl-4 bg-surface rounded-lg border text-body-sm text-ink placeholder:text-ink-muted focus:outline-none focus:ring-2 focus:ring-gold/30 ${
                    emailError ? 'border-rose-400 bg-rose-50/30' : 'border-surface-hairline focus:border-gold-border'
                  }`}
                />
              </div>
            </div>
          </div>

          <p className="text-body-xs text-ink-muted leading-relaxed">
            {t('quick_audit.mandatory_email_desc')}
          </p>

          {emailError && (
            <div className="text-xs font-bold text-rose-600 mt-1 flex items-center gap-1">
              <AlertTriangle className="w-3.5 h-3.5" />
              <span>{emailError}</span>
            </div>
          )}
        </div>

        {/* Action Button */}
        <button
          type="submit"
          disabled={isAuditing}
          className="w-full py-3.5 rounded-xl bg-gold text-white font-extrabold text-body-md hover:bg-gold-hover shadow-md transition-all flex items-center justify-center gap-2 disabled:opacity-60"
        >
          {isAuditing ? (
            <>
              <Loader2 className="w-5 h-5 animate-spin" />
              <span>
                {progressMsg} ({progressPercent}%)
              </span>
            </>
          ) : (
            <>
              <Sparkles className="w-4 h-4" />
              <span>{t('quick_audit.run_button')}</span>
            </>
          )}
        </button>

        {/* Live Progress Bar */}
        {isAuditing && (
          <div className="w-full bg-surface-hairline h-2 rounded-full overflow-hidden mt-2">
            <div
              className="bg-gold h-full transition-all duration-300"
              style={{ width: `${progressPercent}%` }}
            ></div>
          </div>
        )}
      </form>

      {/* Warning Notice Banner */}
      {sitemapNotice && (
        <div className="p-4 bg-amber-50 border border-amber-200 rounded-xl text-body-sm text-amber-900 flex items-start gap-3 animate-in fade-in">
          <Info className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
          <div className="leading-relaxed">{sitemapNotice}</div>
        </div>
      )}

      {/* Email feedback alert ONLY when auditResult is not yet loaded */}
      {emailStatus && !auditResult && (
        <div className="p-4 bg-emerald-50 border border-emerald-200/80 rounded-2xl text-body-sm text-emerald-800 flex items-center gap-2 font-bold animate-in fade-in shadow-sm">
          <CheckCircle className="w-5 h-5 shrink-0 text-emerald-600" />
          <span>{emailStatus}</span>
        </div>
      )}

      {/* Real Audit Results */}
      {auditResult && pages.length > 0 && (
        <div className="space-y-6 animate-in fade-in">
          {/* Post-Audit Success & Download Banner */}
          <div className="editorial-card p-6 bg-gradient-to-br from-gold-tint/40 via-white to-gold-tint/20 border border-gold-border/80 rounded-2xl shadow-sm space-y-4">
            <div className="flex items-start gap-4">
              <div className="w-12 h-12 rounded-2xl bg-emerald-50 text-emerald-700 border border-emerald-200 flex items-center justify-center shrink-0 shadow-sm">
                <CheckCircle className="w-6 h-6 text-emerald-600" />
              </div>
              <div className="flex-1">
                <h3 className="text-title-md font-extrabold text-ink tracking-tight">
                  {t('quick_audit.post_audit_success_title')}
                </h3>
                <p className="text-body-sm text-ink-muted mt-1 leading-relaxed">
                  {t('quick_audit.post_audit_success_desc').replace('{email}', recipientEmail || auditResult.domain)}
                </p>
                {emailStatus && (
                  <div className="mt-2.5 inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-surface border border-surface-hairline text-xs text-ink-muted leading-relaxed">
                    <Info className="w-3.5 h-3.5 text-gold shrink-0" />
                    <span>{emailStatus}</span>
                  </div>
                )}
              </div>
            </div>

            {/* Direct Download Actions */}
            <div className="pt-3 flex items-center gap-3 flex-wrap border-t border-gold-border/40">
              <button
                onClick={() => window.print()}
                className="flex items-center gap-2 px-4 py-2.5 bg-white hover:bg-gold-tint/50 text-ink rounded-xl border border-surface-hairline hover:border-gold-border text-body-sm font-bold shadow-sm transition-all duration-200 active:scale-95"
              >
                <Printer className="w-4 h-4 text-gold" />
                <span>{t('quick_audit.download_pdf_btn')}</span>
              </button>

              <button
                onClick={() => exportStandaloneHTMLReport(auditResult.siteReport, auditResult.domain, isAr)}
                className="flex items-center gap-2 px-4 py-2.5 bg-white hover:bg-gold-tint/50 text-ink rounded-xl border border-surface-hairline hover:border-gold-border text-body-sm font-bold shadow-sm transition-all duration-200 active:scale-95"
              >
                <Globe className="w-4 h-4 text-gold" />
                <span>{t('quick_audit.download_html_btn')}</span>
              </button>

              <button
                onClick={() => exportReportCSV(auditResult.siteReport, auditResult.domain, 'latest')}
                className="flex items-center gap-2 px-4 py-2.5 bg-white hover:bg-gold-tint/50 text-ink rounded-xl border border-surface-hairline hover:border-gold-border text-body-sm font-bold shadow-sm transition-all duration-200 active:scale-95"
              >
                <Download className="w-4 h-4 text-gold" />
                <span>{t('quick_audit.export_csv_btn')}</span>
              </button>
            </div>
          </div>

          {/* Summary Metric Header */}
          <div className="editorial-card p-6 flex flex-col md:flex-row items-center justify-between gap-6 bg-white rounded-2xl border border-surface-hairline shadow-sm">
            <div className="space-y-2">
              <div className="text-xs font-bold uppercase tracking-wider text-gold">
                {t('quick_audit.results_title')}
              </div>
              <h2 className="text-title-lg font-black text-ink">
                {auditResult.domain}
              </h2>
              
              <div className="flex items-center gap-2 pt-1 flex-wrap">
                <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-surface border border-surface-hairline text-xs font-bold text-ink shadow-sm">
                  <span className="text-ink-muted">{t('quick_audit.pages_crawled')}:</span>
                  <span className="text-gold font-extrabold">{auditResult.summary?.total_crawled || pages.filter(p => p.statusCode > 0).length || pages.length}</span>
                  {auditResult.summary?.total_discovered && auditResult.summary.total_discovered > (auditResult.summary.total_crawled || pages.filter(p => p.statusCode > 0).length) ? (
                    <span className="text-ink-muted text-[11px] font-normal">
                      / {auditResult.summary.total_discovered} {isAr ? 'مستكشف' : 'discovered'}
                    </span>
                  ) : null}
                </div>
                <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-50 border border-emerald-200/70 text-xs font-bold text-emerald-700 shadow-sm">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500"></span>
                  <span>{auditResult.summary.status_distribution.ok_200} {isAr ? 'صفحة سليمة (200)' : '200 OK'}</span>
                </div>
                <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-50 border border-amber-200/70 text-xs font-bold text-amber-700 shadow-sm">
                  <span className="w-1.5 h-1.5 rounded-full bg-amber-500"></span>
                  <span>{auditResult.summary.status_distribution.redirect_3xx} {isAr ? 'تحويلات (301)' : 'Redirects (301)'}</span>
                </div>
                <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-rose-50 border border-rose-200/70 text-xs font-bold text-rose-700 shadow-sm">
                  <span className="w-1.5 h-1.5 rounded-full bg-rose-500"></span>
                  <span>{auditResult.summary.status_distribution.not_found_404} {isAr ? 'أخطاء (404)' : 'Broken (404)'}</span>
                </div>
                <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-purple-50 border border-purple-200/70 text-xs font-bold text-purple-700 shadow-sm">
                  <span className="w-1.5 h-1.5 rounded-full bg-purple-500"></span>
                  <span>{cannibalization.length} {isAr ? 'تنافس كلمات' : 'Cannibalization'}</span>
                </div>
              </div>
            </div>

            <div className="shrink-0 flex items-center justify-center">
              <GaugeChart score={healthScore || 80} label={t('quick_audit.score_label')} />
            </div>
          </div>

          {/* Sample / Truncation Banner */}
          {auditResult.truncated && (
            <div className="p-4 bg-amber-50/90 border border-amber-200/90 rounded-2xl flex items-center justify-between text-xs text-amber-900 shadow-sm">
              <div className="flex items-center gap-2.5">
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                <span className="font-medium">
                  {auditResult.sampleNotice ||
                    (isAr
                      ? `عينة ممثلة: تم فحص أول ${auditResult.summary?.total_crawled || 60} صفحة بعمق من أصل ${auditResult.summary?.total_discovered || pages.length} رابط مستكشف. للفحص الشامل حتى مليون صفحة، يتم التوجيه عبر محرك بايثون المتقدم.`
                      : `Representative Sample: Deep-audited first ${auditResult.summary?.total_crawled || 60} pages out of ${auditResult.summary?.total_discovered || pages.length} discovered URLs. For comprehensive 1,000,000-page audits, execute via the Core Engine.`)}
                </span>
              </div>
              <span className="shrink-0 text-[11px] font-extrabold px-2.5 py-1 bg-amber-200/70 rounded-lg text-amber-800 border border-amber-300/50">
                {isAr ? 'عينة سريعة' : 'Quick Sample'}
              </span>
            </div>
          )}

          {/* Quick Jump Navigation Bar */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <button
              onClick={onNavigateToSiteReport}
              className="p-4 bg-white rounded-xl border border-gold-border/60 hover:border-gold hover:shadow-md transition-all duration-200 flex items-center justify-between text-right rtl:text-right ltr:text-left group active:scale-[0.99]"
            >
              <div>
                <div className="text-xs font-bold uppercase text-gold">
                  {isAr ? 'التقرير الشامل المفصل' : 'Full In-Depth Report'}
                </div>
                <div className="text-body-md font-black text-ink mt-0.5">
                  {t('quick_audit.view_site_report')}
                </div>
              </div>
              <div className="w-8 h-8 rounded-lg bg-gold-tint border border-gold-border/60 flex items-center justify-center shrink-0">
                <TrendingUp className="w-4 h-4 text-gold group-hover:scale-110 transition-transform" />
              </div>
            </button>

            <button
              onClick={onNavigateToIssues}
              className="p-4 bg-white rounded-xl border border-surface-hairline hover:border-rose-300 hover:shadow-md transition-all duration-200 flex items-center justify-between text-right rtl:text-right ltr:text-left group active:scale-[0.99]"
            >
              <div>
                <div className="text-xs font-bold uppercase text-rose-600">
                  {isAr ? 'المشاكل التقنية' : 'Technical Issues'}
                </div>
                <div className="text-body-md font-black text-ink mt-0.5">
                  {t('quick_audit.view_issues').replace('{count}', String(auditResult.issues.length))}
                </div>
              </div>
              <div className="w-8 h-8 rounded-lg bg-rose-50 border border-rose-200/60 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-4 h-4 text-rose-500 group-hover:scale-110 transition-transform" />
              </div>
            </button>

            <button
              onClick={onNavigateToPages}
              className="p-4 bg-white rounded-xl border border-surface-hairline hover:border-gold-border hover:shadow-md transition-all duration-200 flex items-center justify-between text-right rtl:text-right ltr:text-left group active:scale-[0.99]"
            >
              <div>
                <div className="text-xs font-bold uppercase text-gold">
                  {isAr ? 'سجل الروابط' : 'URL Inventory'}
                </div>
                <div className="text-body-md font-black text-ink mt-0.5">
                  {t('quick_audit.view_pages').replace('{count}', String(pages.length))}
                </div>
              </div>
              <div className="w-8 h-8 rounded-lg bg-gold-tint border border-gold-border flex items-center justify-center shrink-0">
                <FileText className="w-4 h-4 text-gold group-hover:scale-110 transition-transform" />
              </div>
            </button>
          </div>

          {/* Section Filter Tabs */}
          <div className="flex bg-white p-1 rounded-xl border border-surface-hairline overflow-x-auto gap-1">
            <button
              onClick={() => setActiveSection('all')}
              className={`px-4 py-2 rounded-lg text-body-sm font-bold whitespace-nowrap transition-colors ${
                activeSection === 'all' ? 'bg-gold text-white shadow-sm' : 'text-ink-muted hover:text-ink'
              }`}
            >
              {isAr ? `كافة الصفحات المفحوصة (${pages.length})` : `All Crawled Pages (${pages.length})`}
            </button>
            <button
              onClick={() => setActiveSection('cannibalization')}
              className={`px-4 py-2 rounded-lg text-body-sm font-bold whitespace-nowrap transition-colors ${
                activeSection === 'cannibalization' ? 'bg-gold text-white shadow-sm' : 'text-ink-muted hover:text-ink'
              }`}
            >
              {isAr ? `تنافس الكلمات (${cannibalization.length})` : `Cannibalization (${cannibalization.length})`}
            </button>
            <button
              onClick={() => setActiveSection('status')}
              className={`px-4 py-2 rounded-lg text-body-sm font-bold whitespace-nowrap transition-colors ${
                activeSection === 'status' ? 'bg-gold text-white shadow-sm' : 'text-ink-muted hover:text-ink'
              }`}
            >
              {isAr ? 'أكواد الحالة والروابط المعطلة' : 'HTTP Status & Broken Links'}
            </button>
            <button
              onClick={() => setActiveSection('schema')}
              className={`px-4 py-2 rounded-lg text-body-sm font-bold whitespace-nowrap transition-colors ${
                activeSection === 'schema' ? 'bg-gold text-white shadow-sm' : 'text-ink-muted hover:text-ink'
              }`}
            >
              {isAr ? 'البيانات المنظمة (Schema)' : 'Structured Data (Schema)'}
            </button>
          </div>

          {/* 1. Cannibalization Section */}
          {activeSection === 'cannibalization' && (
            <div className="editorial-card p-6 border-gold-border bg-gold-tint/20 space-y-4">
              <div className="flex justify-between items-center">
                <h3 className="text-title-sm font-extrabold text-ink flex items-center gap-2">
                  <Layers className="w-5 h-5 text-gold" />
                  <span>{isAr ? 'تضارب وتنافس الكلمات الدلالية بين المقالات' : 'Keyword Cannibalization Conflicts'}</span>
                </h3>
                <span className="text-xs font-bold text-ink-muted">
                  {cannibalization.length} {isAr ? 'حالات تنافس مرصودة' : 'conflicts detected'}
                </span>
              </div>

              {cannibalization.length === 0 ? (
                <div className="p-8 text-center bg-white rounded-xl border border-surface-hairline">
                  <CheckCircle className="w-8 h-8 text-emerald-500 mx-auto mb-2" />
                  <div className="text-body-md font-bold text-ink">
                    {isAr ? 'ممتاز! لا يوجد أي تنافس دلالي أو تكرار بين مقالات الموقع' : 'Excellent! No keyword cannibalization detected.'}
                  </div>
                </div>
              ) : (
                <div className="space-y-4">
                  {cannibalization.map((rawCluster, idx) => {
                    const cluster = resolveCannibalization(rawCluster, isAr);
                    return (
                      <div key={idx} className="p-5 bg-white rounded-xl border border-surface-hairline shadow-sm space-y-3">
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <div className="flex items-center gap-2">
                            <span className="px-2.5 py-1 rounded-full text-xs font-black bg-rose-50 text-rose-600 border border-rose-200">
                              {isAr ? `تطابق بنسبة ${cluster.similarityScore}` : `${cluster.similarityScore} Overlap`}
                            </span>
                            <span className="text-body-sm font-bold text-ink">
                              {cluster.topic}
                            </span>
                          </div>
                          <div className="text-xs text-ink-muted font-mono">
                            {cluster.conflictingKeywords?.slice(0, 5).join(' • ')}
                          </div>
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2">
                          <div className="p-3 bg-emerald-50/50 rounded-lg border border-emerald-200/60">
                            <div className="text-xs font-bold text-emerald-800 mb-1 flex items-center gap-1">
                              <CheckCircle className="w-3.5 h-3.5" />
                              <span>{isAr ? 'المقال الموصى باعتماده كرئيسي (Master)' : 'Recommended Master Article'}</span>
                            </div>
                            <div className="text-body-sm font-bold text-ink truncate">{cluster.masterTitle}</div>
                            <a
                              href={cluster.masterUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-xs font-mono text-gold hover:underline flex items-center gap-1 mt-1 truncate"
                            >
                              <span>{cluster.masterUrl}</span>
                              <ExternalLink className="w-3 h-3 shrink-0" />
                            </a>
                          </div>

                          <div className="p-3 bg-amber-50/50 rounded-lg border border-amber-200/60">
                            <div className="text-xs font-bold text-amber-800 mb-1 flex items-center gap-1">
                              <AlertTriangle className="w-3.5 h-3.5" />
                              <span>{isAr ? 'المقال المنافس المطلوب دمجه أو تحويله' : 'Competing Candidate Article'}</span>
                            </div>
                            <div className="text-body-sm font-bold text-ink truncate">{cluster.candidateTitle}</div>
                            <a
                              href={cluster.candidateUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-xs font-mono text-gold hover:underline flex items-center gap-1 mt-1 truncate"
                            >
                              <span>{cluster.candidateUrl}</span>
                              <ExternalLink className="w-3 h-3 shrink-0" />
                            </a>
                          </div>
                        </div>

                        <div className="p-3 bg-surface rounded-lg text-body-xs text-ink-muted border border-surface-hairline leading-relaxed">
                          <strong className="text-ink">{isAr ? 'الإجراء الموصى به: ' : 'Recommended Action: '}</strong>
                          {cluster.recommendation}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* 2. All Pages Table View with Pagination & Export All */}
          {(activeSection === 'all' || activeSection === 'status' || activeSection === 'schema') && (() => {
            const totalPagesCount = Math.max(1, Math.ceil(pages.length / tablePageSize));
            const paginatedPages = pages.slice((tablePage - 1) * tablePageSize, tablePage * tablePageSize);

            return (
              <div className="editorial-card overflow-hidden">
                <div className="p-4 bg-surface border-b border-surface-hairline flex items-center justify-between">
                  <h3 className="text-title-sm font-extrabold text-ink">
                    {isAr ? 'قائمة الصفحات المفحوصة والمؤشرات التقنية' : 'Crawled URLs & Technical Metrics'}
                  </h3>
                  <span className="text-xs font-bold text-ink-muted font-mono">
                    {pages.length.toLocaleString()} URLs
                  </span>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-right rtl:text-right ltr:text-left text-body-sm">
                    <thead className="bg-surface/50 text-ink-muted text-xs font-bold uppercase border-b border-surface-hairline">
                      <tr>
                        <th className="py-3 px-4">{isAr ? 'الرابط والعنوان' : 'URL & Title'}</th>
                        <th className="py-3 px-4">{isAr ? 'الكود' : 'Status'}</th>
                        <th className="py-3 px-4">{isAr ? 'النوع' : 'Type'}</th>
                        <th className="py-3 px-4">{isAr ? 'الكلمات' : 'Words'}</th>
                        <th className="py-3 px-4">{isAr ? 'البيانات المنظمة' : 'Schemas'}</th>
                        <th className="py-3 px-4">{isAr ? 'المشاكل' : 'Issues'}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-surface-hairline">
                      {paginatedPages.map((p, idx) => {
                        const typeLabel = isAr
                          ? p.pageType === 'home'
                            ? 'الرئيسية'
                            : p.pageType === 'article'
                            ? 'مقال'
                            : p.pageType === 'category'
                            ? 'تصنيف'
                            : 'أخرى'
                          : p.pageType;

                        return (
                          <tr key={idx} className="hover:bg-gold-tint/10 transition-colors">
                            <td className="py-3 px-4 max-w-md">
                              <div className="font-bold text-ink truncate">{p.title || (isAr ? (p.statusCode === 0 ? 'مستكشفة (لم تُفحص بعد)' : 'بدون عنوان') : (p.statusCode === 0 ? 'Discovered (Not Crawled)' : 'Untitled'))}</div>
                              <a
                                href={p.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="font-mono text-xs text-gold hover:underline flex items-center gap-1 mt-0.5 truncate"
                              >
                                <span>{p.url}</span>
                                <ExternalLink className="w-3 h-3 shrink-0" />
                              </a>
                            </td>
                            <td className="py-3 px-4 whitespace-nowrap">
                              <span
                                className={`px-2 py-0.5 rounded text-xs font-black ${
                                  p.statusCode === 0 || p.crawlStatus === 'discovered_not_crawled'
                                    ? 'bg-slate-100 text-slate-700 border border-slate-300'
                                    : p.statusCode === 200
                                    ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                    : p.statusCode >= 300 && p.statusCode < 400
                                    ? 'bg-amber-50 text-amber-700 border border-amber-200'
                                    : 'bg-rose-50 text-rose-700 border border-rose-200'
                                }`}
                              >
                                {p.statusCode === 0 || p.crawlStatus === 'discovered_not_crawled'
                                  ? (isAr ? 'مستكشفة' : 'Discovered')
                                  : p.statusCode}
                              </span>
                            </td>
                            <td className="py-3 px-4 whitespace-nowrap">
                              <span className="px-2 py-0.5 rounded text-xs font-bold bg-surface text-ink-muted border border-surface-hairline">
                                {typeLabel}
                              </span>
                            </td>
                            <td className="py-3 px-4 whitespace-nowrap font-mono text-xs text-ink">
                              {p.wordCount > 0 ? p.wordCount : '-'}
                            </td>
                            <td className="py-3 px-4 whitespace-nowrap">
                              {p.schemas.length > 0 ? (
                                <span className="text-xs font-bold text-purple-700 bg-purple-50 px-2 py-0.5 rounded border border-purple-200">
                                  {p.schemas.slice(0, 2).join(', ')}
                                </span>
                              ) : (
                                <span className="text-xs text-ink-muted">-</span>
                              )}
                            </td>
                            <td className="py-3 px-4 whitespace-nowrap">
                              {p.issues.length > 0 ? (
                                <span className="text-xs font-bold text-rose-600 bg-rose-50 px-2 py-0.5 rounded border border-rose-200">
                                  {p.issues.length} {isAr ? 'مشاكل' : 'issues'}
                                </span>
                              ) : (
                                <span className="text-xs font-bold text-emerald-600 flex items-center gap-1">
                                  <CheckCircle className="w-3.5 h-3.5" />
                                  <span>{isAr ? 'سليمة' : 'Clean'}</span>
                                </span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* Numbered Pagination & Export All Button (Matches User Screenshot Exactly) */}
                <TablePagination
                  currentPage={tablePage}
                  totalPages={totalPagesCount}
                  onPageChange={setTablePage}
                  onExportAll={() => exportAllPagesCSV(pages, auditResult?.domain || 'site')}
                  exportLabel="Export All"
                  totalItems={pages.length}
                  pageSize={tablePageSize}
                  onPageSizeChange={setTablePageSize}
                />
              </div>
            );
          })()}
        </div>
      )}

      {/* Print stylesheet for PDF generation */}
      <style>{`
        @media print {
          body {
            background: #ffffff !important;
            color: #16140f !important;
          }
          nav, aside, header, button, .no-print, [role="navigation"] {
            display: none !important;
          }
          .editorial-card {
            border: 1px solid #e5e5e0 !important;
            box-shadow: none !important;
            break-inside: avoid;
          }
        }
      `}</style>
    </div>
  );
};
