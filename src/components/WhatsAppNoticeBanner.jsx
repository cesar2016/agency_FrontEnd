import { FiAlertTriangle, FiMail } from 'react-icons/fi';

export default function WhatsAppNoticeBanner() {
  return (
    <div
      role="status"
      className="bg-amber-500/20 border-b border-amber-400/50 text-amber-100 px-4 py-2.5 text-center text-xs sm:text-sm font-medium flex items-center justify-center gap-2 flex-wrap relative z-20 w-full shadow-lg"
    >
      <FiAlertTriangle className="text-amber-300 shrink-0" size={16} />
      <span>
        Estimados usuarios, estamos sin línea de WhatsApp por 24 hs. Por favor, comunicarse al mail{' '}
        <a
          href="mailto:proypenweb@gmail.com"
          className="inline-flex items-center gap-1 font-bold underline text-amber-200 hover:text-white transition"
        >
          <FiMail size={14} />
          proypenweb@gmail.com
        </a>
        . Gracias.
      </span>
    </div>
  );
}
