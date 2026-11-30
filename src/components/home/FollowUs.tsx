import { ArrowUpRight, Facebook, Instagram, Youtube } from 'lucide-react';
import { SOCIAL_CHANNELS, SocialChannel } from '../../config/social';

const icons: Record<SocialChannel['name'], React.ElementType> = {
  Instagram,
  YouTube: Youtube,
  Facebook,
};

export default function FollowUs() {
  if (SOCIAL_CHANNELS.length === 0) return null;

  return (
    <section data-testid="home-social-links" aria-labelledby="social-heading" className="max-w-7xl mx-auto px-4 py-6 md:py-8">
      <div className="overflow-hidden border border-amber-400/70 bg-slate-950 shadow-lg shadow-slate-950/10">
        <div className="h-1 bg-gradient-to-r from-amber-300 via-amber-500 to-orange-500" />
        <div className="md:flex md:items-stretch">
          <div className="border-b border-slate-700 px-4 py-4 text-center md:w-[34%] md:border-b-0 md:border-r md:px-7 md:py-6 md:text-left">
            <p className="text-[10px] font-bold uppercase tracking-[0.22em] text-amber-400 sm:text-xs">Follow LucubraElec</p>
            <h2 id="social-heading" className="mt-1 text-lg font-extrabold text-white sm:text-xl md:text-2xl">Guides, reels and product updates</h2>
            <p className="mt-1 hidden text-sm text-slate-400 sm:block">Open a channel to see what we have published.</p>
          </div>

          {/* Always three columns: social links remain horizontal on phones. */}
          <div className="grid min-w-0 flex-1 grid-cols-3 divide-x divide-slate-700">
            {SOCIAL_CHANNELS.map((channel) => {
              const Icon = icons[channel.name];
              return (
                <a
                  key={channel.name}
                  href={channel.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={`${channel.name}, opens in a new tab`}
                  className="group relative flex min-w-0 flex-col items-center justify-center px-2 py-4 text-center transition-colors hover:bg-amber-400 focus:bg-amber-400 active:bg-amber-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-white sm:px-4 sm:py-5 md:py-6"
                >
                  <span className="flex h-9 w-9 items-center justify-center rounded-full border border-slate-600 bg-slate-900 text-amber-400 transition-colors group-hover:border-slate-950 group-hover:bg-slate-950 group-hover:text-amber-300 group-focus:border-slate-950 group-focus:bg-slate-950 group-focus:text-amber-300 group-active:border-slate-950 group-active:bg-slate-950 group-active:text-amber-300 sm:h-11 sm:w-11">
                    <Icon className="h-4 w-4 sm:h-5 sm:w-5" />
                  </span>
                  <span className="mt-2 flex max-w-full items-center gap-1 text-xs font-bold text-white group-hover:text-slate-950 group-focus:text-slate-950 group-active:text-slate-950 sm:text-sm md:text-base">
                    {channel.name}
                    <ArrowUpRight className="hidden h-3.5 w-3.5 sm:block" />
                  </span>
                  <span className="mt-0.5 max-w-full truncate text-[9px] text-slate-400 group-hover:text-slate-800 group-focus:text-slate-800 group-active:text-slate-800 sm:text-[11px] md:text-xs">{channel.handle}</span>
                </a>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
}
