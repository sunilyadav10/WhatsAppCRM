'use client';

import { Suspense, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';
import { useAuth } from '@/hooks/use-auth';
import { toast } from 'sonner';
import { MessageTemplate } from '@/types';
import { Step1ChooseTemplate } from '@/components/broadcasts/step1-choose-template';
import { Step2SelectAudience } from '@/components/broadcasts/step2-select-audience';
import { Step3Personalize } from '@/components/broadcasts/step3-personalize';
import { Step4ScheduleSend } from '@/components/broadcasts/step4-schedule-send';
import { useBroadcastSending } from '@/hooks/use-broadcast-sending';
import type { AudienceConfig } from '@/lib/broadcast-audience';
import { isRetargetResult, parseRules, retargetRules, type SegmentOperator } from '@/lib/segments';
import { Check, CornerDownRight } from 'lucide-react';
import { useTranslations } from 'next-intl';

const steps = [
  { label: 'template', key: 'template' },
  { label: 'audience', key: 'audience' },
  { label: 'personalize', key: 'personalize' },
  { label: 'send', key: 'send' },
] as const;

// `useSearchParams` needs a Suspense boundary for the production build.
export default function NewBroadcastPage() {
  return (
    <Suspense fallback={null}>
      <NewBroadcastWizard />
    </Suspense>
  );
}

/** `?followUp=<broadcast id>&result=<not_read|read_no_reply|...>` */
function readFollowUp(params: URLSearchParams): { id: string; result: SegmentOperator } | null {
  const id = params.get('followUp');
  const result = params.get('result');
  if (!id || !/^[0-9a-f-]{36}$/i.test(id) || !isRetargetResult(result)) return null;
  return { id, result };
}

function NewBroadcastWizard() {
  const router = useRouter();
  const params = useSearchParams();
  const t = useTranslations('Broadcasts.new');
  const tResult = useTranslations('Segments.ops');
  const { accountId } = useAuth();
  const { createAndSendBroadcast, isProcessing, progress } = useBroadcastSending();

  const [currentStep, setCurrentStep] = useState(0);
  const [template, setTemplate] = useState<MessageTemplate | null>(null);
  const [name, setName] = useState('');
  const [followUp] = useState(() => readFollowUp(params));
  const [followUpName, setFollowUpName] = useState<string | null>(null);
  const [audience, setAudience] = useState<AudienceConfig>(() =>
    followUp
      ? { type: 'segment', segment: retargetRules(followUp.id, followUp.result) }
      : { type: 'all' },
  );

  // `?segment=<id>` from the Contacts page: start on that saved segment.
  const [segmentParam] = useState(() => {
    const id = params.get('segment');
    return id && /^[0-9a-f-]{36}$/i.test(id) && !followUp ? id : null;
  });
  useEffect(() => {
    if (!segmentParam) return;
    let cancelled = false;
    void createClient()
      .from('segments')
      .select('id, name, rules')
      .eq('id', segmentParam)
      .maybeSingle()
      .then(({ data }) => {
        if (cancelled || !data) return;
        const seg = data as { id: string; name: string; rules: unknown };
        setAudience({
          type: 'segment',
          segment: parseRules(seg.rules),
          segmentId: seg.id,
          segmentName: seg.name,
        });
      });
    return () => {
      cancelled = true;
    };
  }, [segmentParam]);

  // Name the original broadcast in the banner and the default name.
  useEffect(() => {
    if (!followUp) return;
    let cancelled = false;
    void createClient()
      .from('broadcasts')
      .select('name')
      .eq('id', followUp.id)
      .maybeSingle()
      .then(({ data }) => {
        if (cancelled || !data) return;
        const original = (data as { name: string }).name;
        setFollowUpName(original);
        setName((current) => current || t('followUpName', { name: original }));
      });
    return () => {
      cancelled = true;
    };
  }, [followUp, t]);
  const [variables, setVariables] = useState<
    Record<string, { type: 'static' | 'field' | 'custom_field'; value: string }>
  >({});
  const [headerMediaUrl, setHeaderMediaUrl] = useState('');

  async function handleSend(scheduledAt?: string) {
    if (!template) return;

    try {
      const { broadcastId, interruption } = await createAndSendBroadcast({
        name,
        template,
        audience: {
          type: audience.type,
          tagIds: audience.tagIds,
          customField: audience.customField,
          csvContacts: audience.csvContacts,
          excludeTagIds: audience.excludeTagIds,
          segment: audience.segment,
          segmentId: audience.segmentId,
          segmentName: audience.segmentName,
        },
        variables,
        headerMediaUrl,
        scheduledAt: scheduledAt ?? null,
      });
      if (scheduledAt) {
        toast.success(
          t('toastScheduled', {
            when: new Date(scheduledAt).toLocaleString(undefined, {
              dateStyle: 'medium',
              timeStyle: 'short',
            }),
          }),
        );
      }
      if (interruption === 'lease_lost') toast.warning(t('toastSendTakenOver'));
      if (interruption === 'lease_error') toast.error(t('toastSendInterrupted'));
      router.push(`/broadcasts/${broadcastId}`);
    } catch (err) {
      // Previously swallowed with console.error — the wizard would
      // just no-op, leaving the user confused. Surface the reason.
      const message = err instanceof Error ? err.message : t('broadcastFailed');
      console.error('Broadcast failed:', err);
      toast.error(message);
    }
  }

  /**
   * Writes a draft broadcast row — no recipients, no sending. The user
   * can revisit it via the list page to finish the flow later. We
   * don't persist the in-progress audience/variable config here
   * because the current schema doesn't carry it past `audience_filter`
   * and `template_variables`; those are enough for the user to
   * recognize the draft but not to exactly round-trip into the wizard.
   * A full resume-draft UX is a future polish.
   */
  async function handleSaveDraft() {
    if (!template || !name.trim()) {
      toast.error(t('toastGiveName'));
      return;
    }
    const supabase = createClient();
    const {
      data: { session },
    } = await supabase.auth.getSession();
    const user = session?.user;
    if (!user) {
      toast.error(t('toastNotSignedIn'));
      return;
    }
    if (!accountId) {
      toast.error(t('toastNotLinked'));
      return;
    }

    const { error } = await supabase.from('broadcasts').insert({
      user_id: user.id,
      account_id: accountId,
      name: name.trim(),
      template_name: template.name,
      template_language: template.language ?? 'en_US',
      template_variables: variables,
      audience_filter: {
        type: audience.type,
        tagIds: audience.tagIds,
        segment: audience.segment,
        segmentId: audience.segmentId,
        segmentName: audience.segmentName,
      },
      status: 'draft',
      total_recipients: 0,
      sent_count: 0,
      delivered_count: 0,
      read_count: 0,
      replied_count: 0,
      failed_count: 0,
    });

    if (error) {
      toast.error(t('toastFailedDraft', { error: error.message }));
      return;
    }
    toast.success(t('toastDraftSaved'));
    router.push('/broadcasts');
  }

  return (
    <div className="mx-auto max-w-3xl space-y-8">
      {/* Header */}
      <div>
        <h1 className="text-2xl font-bold text-foreground">{t('title')}</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {t('subtitle')}
        </p>
      </div>

      {followUp && (
        <div className="flex items-start gap-2.5 rounded-xl border border-primary/30 bg-primary/5 px-4 py-3 text-sm">
          <CornerDownRight className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
          <p className="text-foreground">
            {followUpName
              ? t('followUpBanner', { name: followUpName, result: tResult(`result_${followUp.result}`) })
              : t('followUpBannerLoading', { result: tResult(`result_${followUp.result}`) })}
          </p>
        </div>
      )}

      {/* Step Indicator */}
      <div className="flex items-center justify-between">
        {steps.map((step, index) => {
          const isActive = index === currentStep;
          const isCompleted = index < currentStep;

          return (
            <div key={step.key} className="flex flex-1 items-center">
              <div className="flex items-center gap-2">
                <div
                  className={`flex h-8 w-8 items-center justify-center rounded-full text-xs font-medium transition-all ${
                    isCompleted
                      ? 'bg-primary text-primary-foreground'
                      : isActive
                        ? 'border-2 border-primary bg-primary/10 text-primary'
                        : 'border border-border bg-muted text-muted-foreground'
                  }`}
                >
                  {isCompleted ? <Check className="h-4 w-4" /> : index + 1}
                </div>
                <span
                  className={`hidden text-sm font-medium sm:block ${
                    isActive ? 'text-foreground' : isCompleted ? 'text-primary' : 'text-muted-foreground'
                  }`}
                >
                  {t(`steps.${step.label}`)}
                </span>
              </div>
              {index < steps.length - 1 && (
                <div
                  className={`mx-3 h-px flex-1 ${
                    index < currentStep ? 'bg-primary' : 'bg-muted'
                  }`}
                />
              )}
            </div>
          );
        })}
      </div>

      {/* Step Content */}
      <div className="relative min-h-[400px]">
        <div
          className="transition-all duration-300 ease-in-out"
          style={{
            opacity: isProcessing ? 0.6 : 1,
            pointerEvents: isProcessing ? 'none' : 'auto',
          }}
        >
          {currentStep === 0 && (
            <Step1ChooseTemplate
              selectedTemplate={template}
              onSelect={setTemplate}
              onNext={() => setCurrentStep(1)}
              onBack={() => router.push('/broadcasts')}
            />
          )}
          {currentStep === 1 && (
            <Step2SelectAudience
              audience={audience}
              onUpdate={setAudience}
              onNext={() => setCurrentStep(2)}
              onBack={() => setCurrentStep(0)}
            />
          )}
          {currentStep === 2 && template && (
            <Step3Personalize
              template={template}
              variables={variables}
              onUpdate={setVariables}
              headerMediaUrl={headerMediaUrl}
              onHeaderMediaUrlChange={setHeaderMediaUrl}
              onNext={() => setCurrentStep(3)}
              onBack={() => setCurrentStep(1)}
            />
          )}
          {currentStep === 3 && template && (
            <Step4ScheduleSend
              name={name}
              onNameChange={setName}
              template={template}
              audience={audience}
              onSend={handleSend}
              onSaveDraft={handleSaveDraft}
              onBack={() => setCurrentStep(2)}
              isProcessing={isProcessing}
              progress={progress}
            />
          )}
        </div>
      </div>
    </div>
  );
}
