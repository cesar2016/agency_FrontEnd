import { FiAlertTriangle, FiMail } from 'react-icons/fi';

export default function WhatsAppNoticeBanner() {
  return (
    <div
      role="status"
      className="bg-red-700/95 border-b-2 border-red-400 text-white px-6 py-5 text-center text-base sm:text-xl font-bold leading-snug flex items-center justify-center gap-3 flex-wrap relative z-20 w-full shadow-2xl"
    >
      <FiAlertTriangle className="text-yellow-300 shrink-0" size={28} />
      <span>
        Estimados usuarios, estamos sin línea de WhatsApp por 24 hs. Por favor, comunicarse al mail{' '}
        <a
          href="mailto:proypenweb@gmail.com"
          className="inline-flex items-center gap-1.5 font-extrabold underline text-yellow-200 hover:text-white transition"
        >
          <FiMail size={22} />
          proypenweb@gmail.com
        </a>
        . Gracias.
      </span>
    </div>
  );
}
