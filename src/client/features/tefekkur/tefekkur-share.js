(function () {
    const ns = window.RoTaKipTefekkur;
    const MAX_PREPARED_FILES = 6;
    const preparedFiles = new Map();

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

    async function fetchImageFile(item) {
        const response = await fetch(item.image);
        if (!response.ok) throw new Error('Görsel indirilemedi.');
        const blob = await response.blob();
        const name = item.name || `tefekkur.${(blob.type.split('/')[1] || 'jpg').replace('jpeg', 'jpg')}`;
        return new File([blob], name, { type: blob.type || 'image/jpeg' });
    }

    // Paylaşım dosyası slayt gösterilirken arka planda hazırlanır. iOS Safari, kullanıcı
    // dokunuşundan sonra uzun süren işler bitene kadar paylaşım menüsünü açmaya izin vermez.
    function prepareFile(item, label) {
        if (!item) return Promise.resolve(null);
        const key = item.key;
        if (preparedFiles.has(key)) return preparedFiles.get(key);
        const promise = (item.image ? fetchImageFile(item) : window.RoTaKipQuoteCard.render(item, label))
            .catch(error => {
                preparedFiles.delete(key);
                throw error;
            });
        preparedFiles.set(key, promise);
        while (preparedFiles.size > MAX_PREPARED_FILES) {
            preparedFiles.delete(preparedFiles.keys().next().value);
        }
        return promise;
    }

    function openFallbackSheet({ item, text, file, label }) {
        const shareTarget = text || absoluteUrl(item.image);
        ns.openSheet({
            title: label ? `${label} · Paylaş` : 'Paylaş',
            className: 'is-share',
            labelId: 'tefekkurShareTitle',
            render(body, close) {
                body.innerHTML = `
                    <div class="tefekkur-share-options">
                        <button type="button" data-share="whatsapp" data-autofocus><i class="fa-brands fa-whatsapp" aria-hidden="true"></i><span>WhatsApp'ta paylaş</span></button>
                        <button type="button" data-share="x"><i class="fa-brands fa-x-twitter" aria-hidden="true"></i><span>X'te paylaş</span></button>
                        ${file ? '<button type="button" data-share="download"><i class="fa-solid fa-download" aria-hidden="true"></i><span>Görseli indir</span></button>' : ''}
                        ${text ? '<button type="button" data-share="copy"><i class="fa-regular fa-copy" aria-hidden="true"></i><span>Metni kopyala</span></button>' : ''}
                    </div>
                `;
                body.addEventListener('click', async event => {
                    const option = event.target.closest('[data-share]')?.dataset.share;
                    if (!option) return;
                    if (option === 'whatsapp') {
                        window.open(`https://wa.me/?text=${encodeURIComponent(shareTarget)}`, '_blank', 'noopener');
                    } else if (option === 'x') {
                        const tweet = shareTarget.length > 260 ? `${shareTarget.slice(0, 257)}…` : shareTarget;
                        window.open(`https://twitter.com/intent/tweet?text=${encodeURIComponent(tweet)}`, '_blank', 'noopener');
                    } else if (option === 'download') {
                        ns.downloadBlob(file, file.name);
                    } else if (option === 'copy') {
                        try {
                            await ns.copyText(text);
                            ns.toast('Panoya kopyalandı');
                        } catch (_error) {
                            ns.toast('Kopyalanamadı', 'error');
                        }
                    }
                    close();
                });
            }
        });
    }

    async function shareItem(item, { label }) {
        if (!item) return;
        const text = item.image ? '' : composeText(item);
        let file = null;
        try {
            file = await prepareFile(item, label);
        } catch (error) {
            console.warn('Paylaşım görseli hazırlanamadı:', error);
        }

        if (typeof navigator.share === 'function') {
            const data = { title: `RoTaKip · ${label}` };
            const canShareFile = file && (typeof navigator.canShare !== 'function' || navigator.canShare({ files: [file] }));
            if (canShareFile) {
                // Görsel hazırsa yalnız görsel gider; yazı yalnızca görsel oluşturulamazsa paylaşılır.
                data.files = [file];
                delete data.title;
            } else if (text) {
                data.text = text;
            } else {
                data.url = absoluteUrl(item.image);
            }
            try {
                await navigator.share(data);
                return;
            } catch (error) {
                if (error?.name === 'AbortError') return;
                console.warn('Paylaşım menüsü açılamadı:', error);
            }
        }
        openFallbackSheet({ item, text, file, label });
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
        prepareFile,
        shareItem,
        shareLink
    };
})();
