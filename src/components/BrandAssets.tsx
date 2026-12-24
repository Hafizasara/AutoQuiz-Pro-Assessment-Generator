import React from 'react';

interface LogoProps {
  variant?: 'light' | 'dark';
  compact?: boolean;
  isDarkTheme?: boolean;
}

const LIGHT_LOGO_SRC = '/assets/aistudio/image_18c33fff.png';
const DARK_LOGO_SRC = '/assets/aistudio/WhatsApp_Image_2026-12-17_at_11.29.50_AM__1__cc591019.jpeg';

export function AutoQuizLogo({ variant = 'light', compact = false, isDarkTheme }: LogoProps) {
  const isDarkText = variant === 'dark' || Boolean(isDarkTheme);
  return (
    <div className="inline-flex items-center gap-2.5 shrink-0">
      {typeof isDarkTheme === 'boolean' ? (
        <img
          src={isDarkTheme ? DARK_LOGO_SRC : LIGHT_LOGO_SRC}
          alt="AutoQuiz Pro Logo"
          className="w-9 h-9 rounded-xl object-cover shrink-0 shadow-sm"
        />
      ) : (
        <>
          <img
            src={LIGHT_LOGO_SRC}
            alt="AutoQuiz Pro Logo"
            className="w-9 h-9 rounded-xl object-cover shrink-0 shadow-sm dark:hidden"
          />
          <img
            src={DARK_LOGO_SRC}
            alt="AutoQuiz Pro Logo"
            className="w-9 h-9 rounded-xl object-cover shrink-0 shadow-sm hidden dark:block"
          />
        </>
      )}
      {!compact && (
        <span
          className={`text-lg font-extrabold tracking-tight whitespace-nowrap ${
            isDarkText ? 'text-white' : 'text-[#4F46E5] dark:text-white'
          }`}
        >
          AutoQuiz Pro
        </span>
      )}
    </div>
  );
}

export function UniversityLogoBadge({
  name,
  logoText,
  logoUrl,
  compact = false,
}: {
  name: string;
  logoText: string;
  logoUrl?: string;
  compact?: boolean;
}) {
  const safeName = name || '';
  const safeLogoText = logoText || '';
  const isPtut = safeName.toLowerCase().includes('punjab') || safeLogoText.toLowerCase().includes('ptut');
  const isDataUrl = safeLogoText.startsWith('data:image') || safeLogoText.startsWith('http');
  const resolvedCustomImg = logoUrl && logoUrl.length > 0 ? logoUrl : isDataUrl ? safeLogoText : null;
  const logoExplicitlyRemoved = logoUrl === '';
  const badgeImg =
    resolvedCustomImg ||
    (isPtut
      ? '/assets/aistudio/WhatsApp_Image_2026-12-17_at_11.29.50_AM_c02e8120.jpeg'
      : '/assets/aistudio/WhatsApp_Image_2026-12-17_at_11.29.50_AM__2__c96f6371.jpeg');

  const monogram = (safeLogoText && !isDataUrl ? safeLogoText : safeName.slice(0, 4)).slice(0, 4).toUpperCase();

  return (
    <div
      className={`flex items-center gap-2.5 rounded-lg border border-slate-700/70 bg-slate-800/70 ${
        compact ? 'justify-center p-2' : 'px-3 py-2'
      }`}
      title={name}
    >
      {logoExplicitlyRemoved ? (
        <div className="w-7 h-7 rounded-md bg-amber-600/90 text-white font-mono text-[10px] font-bold flex items-center justify-center shrink-0">
          {monogram}
        </div>
      ) : (
        <img
          src={badgeImg}
          alt={name}
          className="w-7 h-7 rounded-md object-cover bg-slate-700 shrink-0"
        />
      )}
      {!compact && (
        <div className="min-w-0">
          <div className="text-xs font-semibold text-slate-100 truncate">{name}</div>
          <div className="text-[11px] text-slate-400 truncate">Tenant Workspace</div>
        </div>
      )}
    </div>
  );
}

export function AstcPartnerLogo() {
  return (
    <div className="flex items-center gap-3.5 px-5 py-3.5 rounded-xl border border-[#E2E8F0] dark:border-slate-800 bg-white dark:bg-slate-900 shadow-sm">
      <img
        src="/assets/aistudio/WhatsApp_Image_2026-12-17_at_11.29.50_AM__2__c96f6371.jpeg"
        alt="AS&TC Logo"
        className="w-10 h-10 rounded-xl object-cover shrink-0"
      />
      <div>
        <div className="text-sm font-bold text-[#0F172A] dark:text-slate-100 leading-tight">
          Academic Support and Training Center
        </div>
        <div className="text-xs font-mono font-semibold text-[#64748B] dark:text-slate-400 mt-0.5">AS&amp;TC &bull; Training &amp; Academic Center</div>
      </div>
    </div>
  );
}

export function PtutPartnerLogo() {
  return (
    <div className="flex items-center gap-3.5 px-5 py-3.5 rounded-xl border border-[#E2E8F0] dark:border-slate-800 bg-white dark:bg-slate-900 shadow-sm">
      <img
        src="/assets/aistudio/WhatsApp_Image_2026-12-17_at_11.29.50_AM_c02e8120.jpeg"
        alt="PTUT Logo"
        className="w-10 h-10 rounded-xl object-cover shrink-0"
      />
      <div>
        <div className="text-sm font-bold text-[#0F172A] dark:text-slate-100 leading-tight">
          Punjab Tianjin University of Technology
        </div>
        <div className="text-xs font-mono font-semibold text-[#64748B] dark:text-slate-400 mt-0.5">PTUT &bull; Academic Institution</div>
      </div>
    </div>
  );
}
