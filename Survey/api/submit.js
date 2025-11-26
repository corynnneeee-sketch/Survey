// Import the required libraries
import { Storage } from '@google-cloud/storage';
import formidable from 'formidable';
import path from 'path';
import os from 'os';
import fs from 'fs';

// --- Vercel Configuration ---
// Crucial: We must tell Vercel's serverless function NOT to parse the body 
// because 'formidable' needs the raw stream to handle multipart/form-data.
export const config = {
  api: {
    bodyParser: false,
  },
};

// --- Helper: Decode Credentials ---
function getServiceAccountCredentials() {
    const base64Key = process.env.GCS_SERVICE_ACCOUNT_KEY_BASE64;
    
    if (!base64Key) {
        throw new Error('GCS_SERVICE_ACCOUNT_KEY_BASE64 is missing. Check Vercel Environment Variables.');
    }

    // Decode the key from base64 string to a JSON string
    const jsonString = Buffer.from(base64Key, 'base64').toString('utf8');
    
    // Return the parsed JSON object
    return JSON.parse(jsonString);
}


export default async function handler(req, res) {
    if (req.method !== 'POST') {
        res.setHeader('Allow', ['POST']);
        // Use a friendly, consistent JSON error format
        return res.status(405).json({ success: false, message: `Method ${req.method} is not allowed. Please use POST.` });
    }
    
    // --- 1. Initialize Google Cloud Storage Client ---
    let uploadedFile = null; // Declare here for access in the cleanup (finally) block
    let temporaryFilePath = null;

    try {
        const credentials = getServiceAccountCredentials();

        const storage = new Storage({
            projectId: process.env.GCS_PROJECT_ID,
            credentials: {
                client_email: credentials.client_email,
                // Replace escaped newlines with actual newlines in the private key
                private_key: credentials.private_key.replace(/\\n/g, '\n'),
            },
        });

        const bucketName = process.env.GCS_BUCKET_NAME;
        const bucket = storage.bucket(bucketName);


        // --- 2. Parse Form Data using Formidable ---
        const form = formidable({
            uploadDir: os.tmpdir(), // Use a temporary directory for file upload
            keepExtensions: true,
            maxFileSize: 5 * 1024 * 1024, // 5MB limit
        });

        // Use a Promise wrapper for formidable to handle async/await
        const [fields, files] = await new Promise((resolve, reject) => {
            form.parse(req, (err, fields, files) => {
                if (err) {
                    // This often catches maxFileSize exceeded or invalid multipart data
                    console.error('Formidable parsing error:', err.message);
                    return reject({ status: 413, message: `File upload failed. Check file size limits. (${err.message})` });
                }
                resolve([fields, files]);
            });
        });

        // Get file and fields (Formidable 3+ returns values as arrays)
        uploadedFile = files.document?.[0]; 
        const name = fields.name?.[0];
        const email = fields.email?.[0];
        
        if (!uploadedFile) {
            return res.status(400).json({ success: false, message: 'No file was submitted. Please select a document.' });
        }
        if (!name || !email) {
             return res.status(400).json({ success: false, message: 'Missing required fields (Name or Email).' });
        }
        
        temporaryFilePath = uploadedFile.filepath;

        // --- 3. Upload File to Google Cloud Storage ---
        
        const fileExtension = path.extname(uploadedFile.originalFilename);
        const timestamp = Date.now();
        // Create a unique, descriptive filename for GCS
        const safeName = name.toLowerCase().replace(/[^a-z0-9]/g, '_');
        const gcsFileName = `uploads/${safeName}-${timestamp}${fileExtension}`;

        const fileReadStream = fs.createReadStream(temporaryFilePath);
        
        // Use the pipe method to efficiently upload the file stream
        await new Promise((resolve, reject) => {
            fileReadStream
                .pipe(
                    bucket.file(gcsFileName).createWriteStream({
                        metadata: {
                            contentType: uploadedFile.mimetype,
                            // Store form data as custom metadata in GCS
                            metadata: {
                                submitted_by_name: name,
                                submitted_by_email: email,
                            },
                        },
                        resumable: false, // Recommended for smaller files/serverless
                    })
                )
                .on('error', (err) => {
                    console.error('GCS Upload Stream Error:', err);
                    reject({ status: 500, message: 'Failed to upload file to storage bucket.' });
                })
                .on('finish', () => resolve());
        });


        // --- 4. Return Success Response ---
        return res.status(200).json({
            success: true,
            message: `Submission successful! Your file "${uploadedFile.originalFilename}" has been uploaded.`,
            gcs_path: gcsFileName,
        });

    } catch (err) {
        // Handle custom errors thrown during parsing/GCS interaction
        const statusCode = err.status || 500;
        const errorMessage = err.message || 'An internal error occurred on the server.';

        return res.status(statusCode).json({ success: false, message: errorMessage });
    } finally {
        // --- 5. Cleanup ---
        // Always delete the temporary file after processing to free up space
        if (temporaryFilePath && fs.existsSync(temporaryFilePath)) {
            try {
                fs.unlinkSync(temporaryFilePath);
            } catch (cleanupErr) {
                console.warn('Failed to delete temporary file:', cleanupErr);
            }
        }
    }
}