(function () {
    const ns = window.RoTaKipTefekkur;

    function absoluteUrl(url) {
        return new URL(url, window.location.href).href;
    }

    function composeText(item) {
        return [
            item.arabic,
            item.title,
            item.text,
            item.caption ? `— ${item.caption}` : ''
        ].filter(Boolean).join('\n');
    }

    function slugify(value) {
        return String(value || '')
            .toLocaleLowerCase('tr-TR')
            .replace(/ı/g, 'i')
            .normalize('NFD')
            .replace(/[̀-ͯ]/g, '')
            .replace(/[^a-z0-9]+/g, '-')
            .replace(/^-+|-+$/g, '');
    }

    // Paylaş düğmesi görsel penceresini açar (shared/share-studio.js): kullanıcı boyutu, yazıyı ve arka planı
    // ayarlar, önizler; oradan kopyalar, galeriye kaydeder ya da paylaşır.
    function shareItem(item, { label, section = '' }) {
        if (!item) return;
        const fileName = item.image
            ? (item.name || 'tefekkur.jpg')
            : `${slugify(label) || 'tefekkur'}-${slugify(item.title || '').slice(0, 40) || 'rotakip'}.png`;
        window.RoTaKipShareStudio.open({ item, label, fileName, section, toast: ns.toast });
    }

    // Dosyası olmayan, yalnız bağlantı içeren paylaşım (ör. ilahi videosu).
    async function shareLink({ title, text, url, label }) {
        if (!url) return;
        if (typeof navigator.share === 'function') {
            try {
                await navigator.share({ title: `RoTaKip · ${label}`, text, url });
                return;
            } catch (error) {
                if (error?.name === 'AbortError') return;
                console.warn('Paylaşım menüsü açılamadı:', error);
            }
        }
        const message = [text || title, url].filter(Boolean).join('\n');
        ns.openSheet({
            title: `${label} · Paylaş`,
            className: 'is-share',
            labelId: 'tefekkurShareTitle',
            render(body, close) {
                body.innerHTML = `
                    <div class="tefekkur-share-options">
                        <button type="button" data-share="whatsapp" data-autofocus><i class="fa-brands fa-whatsapp" aria-hidden="true"></i><span>WhatsApp'ta paylaş</span></button>
                        <button type="button" data-share="x"><i class="fa-brands fa-x-twitter" aria-hidden="true"></i><span>X'te paylaş</span></button>
                        <button type="button" data-share="copy"><i class="fa-regular fa-copy" aria-hidden="true"></i><span>Bağlantıyı kopyala</span></button>
                    </div>
                `;
                body.addEventListener('click', async event => {
                    const option = event.target.closest('[data-share]')?.dataset.share;
                    if (!option) return;
                    if (option === 'whatsapp') {
                        window.open(`https://wa.me/?text=${encodeURIComponent(message)}`, '_blank', 'noopener');
                    } else if (option === 'x') {
                        window.open(`https://twitter.com/intent/tweet?text=${encodeURIComponent(text || title || '')}&url=${encodeURIComponent(url)}`, '_blank', 'noopener');
                    } else if (option === 'copy') {
                        try {
                            await ns.copyText(url);
                            ns.toast('Bağlantı kopyalandı');
                        } catch (_error) {
                            ns.toast('Kopyalanamadı', 'error');
                        }
                    }
                    close();
                });
            }
        });
    }

    function imageToPngBlob(url) {
        return new Promise((resolve, reject) => {
            const image = new Image();
            image.onload = () => {
                const canvas = document.createElement('canvas');
                canvas.width = image.naturalWidth;
                canvas.height = image.naturalHeight;
                canvas.getContext('2d').drawImage(image, 0, 0);
                canvas.toBlob(blob => (blob ? resolve(blob) : reject(new Error('Görsel dönüştürülemedi'))), 'image/png');
            };
            image.onerror = () => reject(new Error('Görsel yüklenemedi'));
            image.src = url;
        });
    }

    // Görsel panoya PNG olarak kopyalanır; desteklenmiyorsa bağlantısı kopyalanır.
    async function copyItem(item) {
        if (!item) return null;
        if (!item.image) {
            await ns.copyText(composeText(item));
            return 'text';
        }
        if (navigator.clipboard?.write && typeof window.ClipboardItem === 'function' && window.isSecureContext) {
            try {
                await navigator.clipboard.write([new window.ClipboardItem({ 'image/png': imageToPngBlob(item.image) })]);
                return 'image';
            } catch (error) {
                console.warn('Görsel panoya kopyalanamadı, bağlantı kopyalanacak:', error);
            }
        }
        await ns.copyText(absoluteUrl(item.image));
        return 'link';
    }

    ns.share = {
        composeText,
        copyItem,
        shareItem,
        shareLink
    };
})();
