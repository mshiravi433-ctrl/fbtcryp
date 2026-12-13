import { useEffect, useRef, useState } from 'react';
import { useStill } from '../AnimatedIcon';

/** Stop decorative work offscreen, in a hidden tab, or under reduced motion. */
export function useBannerMotion() {
  const ref = useRef(null);
  const still = useStill();
  const policyStops = () => typeof document !== 'undefined' && (
    document.documentElement.dataset.native === 'true' ||
    document.documentElement.dataset.lite === 'true' ||
    document.documentElement.dataset.reduceMotion === 'true' ||
    ['lite', 'reduce'].includes(document.documentElement.dataset.motion) ||
    document.documentElement.dataset.perf === 'lite'
  );
  const [policyStill, setPolicyStill] = useState(policyStops);
  const [visible, setVisible] = useState(true);
  const [foreground, setForeground] = useState(() => typeof document === 'undefined' || !document.hidden);
  useEffect(() => {
    if (typeof MutationObserver === 'undefined') return;
    const observer = new MutationObserver(() => setPolicyStill(policyStops()));
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-native', 'data-motion', 'data-perf', 'data-lite', 'data-reduce-motion'] });
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    const update = () => setForeground(!document.hidden);
    document.addEventListener('visibilitychange', update);
    return () => document.removeEventListener('visibilitychange', update);
  }, []);
  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined' || !ref.current) return;
    const observer = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting), { threshold: .05 });
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, []);
  return { ref, moving: !still && !policyStill && visible && foreground };
}

export const bannerCopy = lang => String(lang).startsWith('fa') ? {
  explore: 'مسیر بعدی تو', pause: 'توقف گردش خودکار بنر', resume: 'ادامهٔ گردش خودکار بنر',
  sections: 'بخش‌های برنامه', chapter: 'کشف امکانات', launch: 'از ایده، تا توکن', world: 'یک نگاه، فراتر از کریپتو'
} : String(lang).startsWith('ar') ? {
  explore: 'خطوتك التالية', pause: 'إيقاف التبديل التلقائي', resume: 'متابعة التبديل التلقائي',
  sections: 'أقسام التطبيق', chapter: 'اكتشف الإمكانات', launch: 'من الفكرة إلى التوكن', world: 'نظرة تتجاوز الكريبتو'
} : {
  explore: 'YOUR NEXT MOVE', pause: 'Pause automatic banner rotation', resume: 'Resume automatic banner rotation',
  sections: 'App destinations', chapter: 'Discover the possibilities', launch: 'From idea to token', world: 'A wider perspective'
};
