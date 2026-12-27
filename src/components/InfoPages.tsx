import Link from '@/components/IntentLink'
import { TemplateText } from '@/components/TemplateText'
import { AccountPanel } from '@/components/AccountPanel'
import { Rich } from '@/components/Rich'
import { SiteFooter } from '@/components/SiteFooter'
import { Surface } from '@/components/Surface'
import { CheckIcon, InstagramIcon, PinterestIcon, TikTokIcon, TwitterXIcon } from '@/components/icons'
import { PRO_GROUPS } from '@/config/pro'
import { siteConfig } from '@/config/site'
import { PRO_EMAIL, PRO_SUBJECT, proGmailUrl, proMailto, SUPPORT_PRICES } from '@/config/support'
import { fill, type Locale } from '@/lib/i18n'
import { contentFor } from '@/lib/localeContent'
import { localePath } from '@/lib/localeRoutes'
import { infoStructuredData, jsonLdText } from '@/lib/structuredData'
import type { CSSProperties, ReactNode } from 'react'

// Balanced so a two-line heading never strands its last word ("run." on /pro).
const PAGE_H1 = 'text-3xl font-bold tracking-tight text-white text-balance sm:text-4xl'
// Pretty, not balanced: a paragraph keeps its full measure and only refuses an orphan ("them.").
const PAGE_INTRO = 'mx-auto mt-3 max-w-xl text-sm text-pretty text-white/70 md:text-base'

const PRIVACY_UPDATED = '2026-10-31'
const TERMS_UPDATED = '2026-12-24'

const LINK = 'text-cyan-300 underline underline-offset-2 hover:text-cyan-200'

const EmailLink = ({ subject }: { subject?: string }) => (
  <a
    className={`${LINK} wrap-anywhere`}
    href={`mailto:${siteConfig.supportEmail}${subject ? `?subject=${encodeURIComponent(subject)}` : ''}`}
  >
    {siteConfig.supportEmail}
  </a>
)

const AuthorLink = () => (
  <a className={LINK} href={siteConfig.author.url}>
    {siteConfig.author.name}
  </a>
)

function formatDate(iso: string, locale: Locale): string {
  const tag = locale === 'en' ? 'en-GB' : locale
  return new Intl.DateTimeFormat(tag, {
    dateStyle: 'long',
    timeZone: 'UTC',
  }).format(new Date(iso))
}

type InfoPage = 'pro' | 'privacy' | 'terms'
const isInfoPath = (path: string) => ['/pro', '/privacy', '/terms'].includes(path)

function Shell({
  locale,
  path,
  children,
}: {
  locale: Locale
  path: string
  children: ReactNode
}) {
  return (
    <div className='app-bg relative min-h-[100dvh] overflow-clip'>
      <div className='relative z-10 mx-auto max-w-3xl px-4 py-10 sm:py-16'>
        {isInfoPath(path) && (
          <script
            type='application/ld+json'
            dangerouslySetInnerHTML={{
              __html: jsonLdText(infoStructuredData(path.slice(1) as InfoPage, locale)),
            }}
          />
        )}
        <main>{children}</main>
        <SiteFooter locale={locale} path={path} />
      </div>
    </div>
  )
}

function BackLink({ locale, label }: { locale: Locale; label: string }) {
  return (
    <Link
      href={localePath(locale, '/')}
      className='mt-10 inline-block text-sm text-cyan-300 hover:text-cyan-200'
    >
      {label}
    </Link>
  )
}

function LegalDocument({
  locale,
  path,
  updated,
  doc,
  parts,
}: {
  locale: Locale
  path: string
  updated: string
  doc: {
    title: string
    sections: Array<{ heading: string; paragraphs: string[] }>
  }
  parts: Record<string, ReactNode>
}) {
  const { shared } = contentFor(locale).copy.legal
  return (
    <Shell locale={locale} path={path}>
      <h1 className={PAGE_H1}>
        {doc.title}
      </h1>
      <p className='mt-2 text-sm text-white/50'>
        {fill(shared.lastUpdated, { date: formatDate(updated, locale) })}
      </p>
      {locale !== 'en' && (
        <p className='mt-4 rounded-xl border border-white/10 bg-white/[0.03] p-3 text-sm text-white/70'>
          <Rich
            text={shared.translationNote}
            parts={{
              english: (
                <Link href={path} className={LINK}>
                  {shared.englishVersion}
                </Link>
              ),
            }}
          />
        </p>
      )}

      <div className='mt-8 space-y-6 text-sm leading-relaxed text-white/70 md:text-base'>
        {doc.sections.map((section) => (
          <section key={section.heading}>
            <h2 className='mb-2 text-lg font-semibold text-white'>
              {section.heading}
            </h2>
            {section.paragraphs.map((paragraph, i) => (
              <p key={paragraph} className={i > 0 ? 'mt-2' : undefined}>
                <Rich text={paragraph} parts={parts} />
              </p>
            ))}
          </section>
        ))}
      </div>

      <BackLink locale={locale} label={shared.backArrow} />
    </Shell>
  )
}

export function PrivacyPage({ locale = 'en' }: { locale?: Locale }) {
  const { privacy } = contentFor(locale).copy.legal
  const account = (
    <Link href={localePath(locale, '/account')} className={LINK}>
      /account
    </Link>
  )
  return (
    <LegalDocument
      locale={locale}
      path='/privacy'
      updated={PRIVACY_UPDATED}
      doc={privacy}
      parts={{ account, email: <EmailLink />, author: <AuthorLink /> }}
    />
  )
}

export function TermsPage({ locale = 'en' }: { locale?: Locale }) {
  const { terms } = contentFor(locale).copy.legal
  return (
    <LegalDocument
      locale={locale}
      path='/terms'
      updated={TERMS_UPDATED}
      doc={terms}
      parts={{
        site: siteConfig.name,
        email: <EmailLink />,
        author: <AuthorLink />,
        notAffiliated: (
          <strong className='text-white/90'>{terms.notAffiliated}</strong>
        ),
      }}
    />
  )
}

export function AccountPage({ locale = 'en' }: { locale?: Locale }) {
  const { account, shared } = contentFor(locale).copy.legal
  return (
    <Shell locale={locale} path='/account'>
      <div className='text-center'>
        <span className='btn-grad inline-flex rounded-full px-3 py-1 text-xs font-semibold tracking-wide uppercase'>
          {account.badge}
        </span>
        <h1 className={`mt-4 ${PAGE_H1}`}>
          {account.h1Lead} <span className='text-grad'>{account.h1Accent}</span>
        </h1>
        <p className={PAGE_INTRO}>
          {account.intro}
        </p>
      </div>

      {/* The prerender paints AccountPanel's skeleton, and hydration swaps it for
          a card that can be far shorter. Holding the skeleton's 480px means the
          swap moves nothing below it. */}
      <div className='mt-8 min-h-120'>
        <AccountPanel />
      </div>

      <BackLink locale={locale} label={shared.back} />
    </Shell>
  )
}

type ProCopy = ReturnType<typeof contentFor>['copy']['legal']['pro']

/** The two ways to support: at the top of /pro, after the files section and under the last perk. */
function PlanButtons({ pro, place = '' }: { pro: ProCopy; place?: '' | '_files' | '_end' }) {
  const button = 'btn-press flex flex-col items-center justify-center gap-0.5 rounded-xl px-[min(1rem,2.5vw)] py-3.5 text-center'
  return (
    <div className='grid grid-cols-1 gap-3 sm:grid-cols-2'>
      <a
        href={proMailto('Monthly or yearly')}
        data-pro-cta={`pro_membership${place}`}
        className={`btn-grad ${button}`}
      >
        <span className='text-sm font-medium'>{pro.membership}</span>
        <span className='text-lg font-bold text-balance tabular-nums'>
          {fill(pro.membershipPrice, {
            monthly: SUPPORT_PRICES.monthly,
            yearly: SUPPORT_PRICES.yearly,
          })}
        </span>
      </a>
      <a
        href={proMailto('Lifetime')}
        data-pro-cta={`pro_lifetime${place}`}
        className={`border border-white/15 bg-white/5 text-white transition-colors hover:bg-white/10 ${button}`}
      >
        <span className='text-sm font-medium text-white/75'>{pro.lifetime}</span>
        <span className='text-lg font-bold text-balance tabular-nums'>
          {fill(pro.lifetimePrice, { lifetime: SUPPORT_PRICES.lifetime })}
        </span>
      </a>
    </div>
  )
}

/** Perks named under the first plan buttons, by position in PRO_BENEFITS: ZIP, auto-save, file names. */
const ALSO = [5, 6, 10]
const sectionOf = (perk: number) => PRO_GROUPS.find((group) => group.perks.some((index) => index === perk))?.id

/** Shapes of links, not somebody's posts: a made-up title would be English on every page. */
const QUEUE_ROWS = [
  { Icon: TikTokIcon, link: 'tiktok.com/@…/video/…', becomes: 'saved', at: '600ms' },
  { Icon: InstagramIcon, link: 'instagram.com/reel/…', becomes: 'saved', at: '1100ms' },
  { Icon: TwitterXIcon, link: 'x.com/…/status/…', becomes: 'resolving', at: '1500ms' },
  { Icon: PinterestIcon, link: 'pinterest.com/pin/…', becomes: null, at: undefined },
] as const

/**
 * The queue as it looks mid-run, because a list of perks never showed anyone what
 * it is. Each row goes from queued to its state once (.queue-was / .queue-now in
 * globals.css). Decoration: the perks below say the same in words.
 */
function QueuePicture({ title, pro }: { title: string; pro: ProCopy }) {
  return (
    <div aria-hidden className='mb-6'>
      <div className='flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1'>
        <span className='text-base font-semibold text-white'>{title}</span>
        <span className='text-sm font-medium text-white/60 tabular-nums'>{pro.queueCount}</span>
      </div>
      <div className='mt-2 divide-y divide-white/[0.08] [mask-image:linear-gradient(to_bottom,black_70%,transparent)]'>
        {QUEUE_ROWS.map(({ Icon, link, becomes, at }) => (
          <div key={link} className='flex flex-wrap items-center gap-x-3 gap-y-1 py-2.5 text-sm'>
            <Icon className='h-4 w-4 shrink-0 text-white' />
            <span dir='ltr' className='min-w-0 flex-1 basis-14 truncate text-start text-white/70 rtl:text-end'>
              {link}
            </span>
            <span className='ms-auto grid shrink-0 justify-items-end font-medium' style={{ '--queue-at': at } as CSSProperties}>
              <span className={`col-start-1 row-start-1 text-white/50 ${becomes ? 'queue-was' : ''}`}>
                {pro.queueWaiting}
              </span>
              {becomes === 'saved' && (
                <span className='queue-now col-start-1 row-start-1 flex items-center gap-1.5 text-emerald-300'>
                  <CheckIcon className='h-3.5 w-3.5 shrink-0' />
                  {pro.queueSaved}
                </span>
              )}
              {becomes === 'resolving' && (
                <span className='queue-now col-start-1 row-start-1 text-cyan-300'>{pro.queueResolving}</span>
              )}
            </span>
          </div>
        ))}
      </div>
    </div>
  )
}

/**
 * The page that used to sell a subscription.
 *
 * It is a donation page now. Two merchants of record refused to process
 * payments for a third-party downloader, the second after every fixable item on
 * their review checklist had been fixed, so there is nothing to buy here and
 * nothing that renews.
 *
 * The extras are still real, and they are still the same four: properties of
 * this site, none of which widen what a link can reach. Since the payment
 * provider suspended the account (2026-11-06) support is arranged by email and
 * switched on by hand (`pnpm pro`) — which changes who runs the payment, not
 * what the money is. There is still no merchant of record here, no entitlement
 * to enforce and no refund policy, because a donation with a thank-you attached
 * is not a sale.
 *
 * What this page must never do is imply the tip buys reach. That claim is what
 * every acceptable-use policy in this space prohibits, and it is what closed
 * the store.
 */
export function ProPage({ locale = 'en' }: { locale?: Locale }) {
  const { copy } = contentFor(locale)
  const { pro, shared } = copy.legal
  const { benefits } = copy.support
  return (
    <Shell locale={locale} path='/pro'>
      <div className='text-center'>
        {/* Capped by the screen: at 320 px with doubled text one word was wider than the page. */}
        <h1 className={`${PAGE_H1} max-sm:text-[min(1.875rem,13vw)] max-sm:leading-tight`}>
          {pro.h1Lead} <span className='text-grad inline-block text-balance'>{pro.h1Accent}</span>
        </h1>
        <p className={PAGE_INTRO}>
          {pro.intro}
        </p>
      </div>

      <Surface glow radius='3xl' className='mt-8 p-5 shadow-2xl sm:p-8'>
        <QueuePicture title={benefits[0].title} pro={pro} />
        <PlanButtons pro={pro} />
        <p className='mt-4 text-center text-sm'>
          <Link href={`${localePath(locale, '/')}#batch`} className={`${LINK} inline-flex min-h-9 items-center`}>
            {pro.tryRun}
          </Link>
        </p>

        {/* The picture shows one extra; these are the others people ask for by name. */}
        <ul className='mt-1 flex flex-wrap justify-center gap-x-5 text-sm'>
          {ALSO.map((perk) => (
            <li key={perk}>
              <a href={`#${sectionOf(perk)}`} className={`${LINK} inline-flex min-h-9 items-center`}>
                {benefits[perk].title}
              </a>
            </li>
          ))}
        </ul>

        <p className='mt-3 text-center text-sm text-pretty text-white/60'>{pro.howItSwitches}</p>
        <p className='mt-3 text-center text-sm text-pretty text-white/60'>
          <Rich
            text={pro.noMailApp}
            parts={{
              // Inline, so a comma after it stays on its line; the ::after is the tap area.
              gmail: (
                <a
                  className={`${LINK} relative whitespace-nowrap after:absolute after:inset-x-0 after:-inset-y-3`}
                  href={proGmailUrl('Any plan')}
                  target='_blank'
                  rel='noopener noreferrer'
                  data-pro-cta='pro_gmail'
                >
                  {pro.openGmail}
                </a>
              ),
              // Plain text, not another mailto: this line is for people whose mailto is dead.
              email: <bdi className='relative wrap-anywhere text-white/85 select-all'>{PRO_EMAIL}</bdi>,
              subject: <bdi className='relative text-white/85 select-all'>{PRO_SUBJECT}</bdi>,
            }}
          />
        </p>
      </Surface>

      {PRO_GROUPS.map(({ id, perks }) => (
        <section
          key={id}
          id={id}
          className='mt-10 scroll-mt-6 border-t border-white/10 pt-6 sm:grid sm:grid-cols-[11rem_minmax(0,1fr)] sm:gap-x-8'
        >
          <h2 className='text-xl font-semibold text-balance text-white'>{pro.groups[id]}</h2>
          <ul className='mt-4 space-y-5 sm:mt-0.5'>
            {perks.map((index) => benefits[index]).map((benefit) => (
              <li key={benefit.title}>
                <h3 className='text-base font-semibold text-white'>{benefit.title}</h3>
                <p className='mt-1 text-sm leading-relaxed text-pretty text-white/70'>
                  <TemplateText text={benefit.body} />
                </p>
              </li>
            ))}
          </ul>
          {/* The file-name ask lands here, past the first pair. */}
          {id === 'files' && (
            <div className='mt-6 sm:col-start-2'>
              <PlanButtons pro={pro} place='_files' />
            </div>
          )}
        </section>
      ))}

      {/* Not in PRO_BENEFITS on purpose: that list is what the *site*
          switches on for an entitled account, and this is a promise from
          a person. Keeping it out of the array is what stops it from
          turning up in the nudges, where an anonymous visitor would read
          it as a feature they are being denied. */}
      <Surface tone='accent' radius='3xl' className='mt-10 p-5 sm:p-8'>
        <h2 className='text-xl font-semibold text-balance text-white'>{pro.directTitle}</h2>
        <p className='mt-2 mb-6 text-sm leading-relaxed text-pretty text-white/75'>{pro.directBody}</p>
        <PlanButtons pro={pro} place='_end' />
        <p className='mt-4 text-sm text-pretty text-white/60'>{pro.levels}</p>
        <p className='mt-3 text-sm text-pretty text-white/60'>
          <Rich
            text={pro.oneOff}
            parts={{
              email: <EmailLink subject='Supporter — switch on the extras' />,
            }}
          />
        </p>
      </Surface>

      <p className='mt-8 text-sm text-pretty text-white/60'>{pro.closing}</p>

      <p className='mt-6 text-center text-xs text-white/50'>
        <Rich
          text={pro.tip}
          parts={{ email: <EmailLink />, author: <AuthorLink /> }}
        />
      </p>

      <BackLink locale={locale} label={shared.back} />
    </Shell>
  )
}
