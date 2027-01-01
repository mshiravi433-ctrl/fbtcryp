import { useEffect, useRef } from 'react';
/** Focus containment, Escape, scroll lock and focus restoration for one modal.
 * It does not hide/unmount the conversation or discard the user's draft. */
export function useModalFocus(ref,onClose) {
  const close=useRef(onClose);close.current=onClose;
  useEffect(()=>{
    const dialog=ref.current;if(!dialog)return;
    const doc=dialog.ownerDocument,previous=doc.activeElement,overflow=doc.body.style.overflow;
    doc.body.style.overflow='hidden';
    const focusable=()=>[...dialog.querySelectorAll('button:not(:disabled),a[href],input:not(:disabled),select:not(:disabled),textarea:not(:disabled),[tabindex="0"]')]
      .filter(el=>!el.closest('[hidden],[inert]') && el.getAttribute('aria-hidden')!=='true');
    (dialog.querySelector('.iaos-nav-close') || focusable()[0] || dialog).focus();
    const keydown=event=>{
      if(event.key==='Escape'){event.preventDefault();event.stopPropagation();close.current?.();return;}
      if(event.key!=='Tab')return;
      const items=focusable(),first=items[0] || dialog,last=items.at(-1) || dialog;
      if(!dialog.contains(doc.activeElement) || !items.length || (event.shiftKey && doc.activeElement===first) || (!event.shiftKey && doc.activeElement===last)){
        event.preventDefault();(event.shiftKey?last:first).focus();
      }
    };
    const contain=event=>{if(!dialog.contains(event.target))(focusable()[0] || dialog).focus();};
    doc.addEventListener('keydown',keydown);doc.addEventListener('focusin',contain);
    return()=>{
      doc.removeEventListener('keydown',keydown);doc.removeEventListener('focusin',contain);doc.body.style.overflow=overflow;
      if(previous?.isConnected)previous.focus();
    };
  },[ref]);
}
