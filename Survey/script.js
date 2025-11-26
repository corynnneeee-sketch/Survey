document.addEventListener('DOMContentLoaded', () => {
    const form = document.getElementById('uploadForm');
    const submitButton = document.getElementById('submitBtn');
    const fileInput = document.getElementById('document');
    const fileNamePreview = document.getElementById('fileNamePreview');
    const toastElement = document.getElementById('toastMessage');

    // --- UX Functionality: File Name Preview ---
    fileInput.addEventListener('change', () => {
        if (fileInput.files.length > 0) {
            fileNamePreview.textContent = fileInput.files[0].name;
            fileNamePreview.style.color = 'var(--text-color)';
        } else {
            fileNamePreview.textContent = 'No file selected';
            fileNamePreview.style.color = '#666';
        }
    });

    // --- UX Functionality: Toast Message ---
    function showToast(msg, isError = false) {
        toastElement.textContent = msg;
        toastElement.className = 'toast'; // Reset class
        toastElement.classList.add(isError ? 'error' : 'success');
        
        // Ensure it's visible, then hide after 5 seconds
        setTimeout(() => {
            toastElement.classList.add('hidden');
        }, 5000);
    }
    
    // Initial hide, in case CSS transition is missed
    toastElement.classList.add('hidden');


    // --- Form Submission Handler ---
    form.addEventListener('submit', async (event) => {
        event.preventDefault();

        submitButton.disabled = true;
        submitButton.textContent = 'Uploading...';
        toastElement.classList.add('hidden'); // Hide any previous toast

        // Gather all form inputs, including the file, using FormData
        const formData = new FormData(form);

        try {
            const response = await fetch('/api/submit', {
                method: 'POST',
                // The browser automatically sets the correct 'Content-Type' header 
                // for FormData with files (multipart/form-data with boundary).
                body: formData
            });

            const result = await response.json();

            if (response.ok && result.success) {
                showToast(`✅ Success! ${result.message}`, false);
                form.reset(); 
                fileNamePreview.textContent = 'No file selected'; // Reset preview
                fileNamePreview.style.color = '#666';
            } else {
                // Backend sent a non-200 status or success: false
                showToast(`❌ Submission Failed: ${result.message || 'An unknown error occurred.'}`, true);
            }
        } catch (error) {
            console.error('Submission failed:', error);
            showToast('❌ Network error. Could not connect to the server.', true);
        } finally {
            submitButton.disabled = false;
            submitButton.textContent = 'Submit & Upload';
        }
    });
});