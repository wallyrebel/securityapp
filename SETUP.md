# SecureTrack - Setup Guide

## 1. Deploy to Cloudflare Pages

1. Push this repo to GitHub (public or private)
2. Go to https://dash.cloudflare.com → **Workers & Pages** → **Create** → **Pages**
3. Connect your GitHub repo
4. Build settings: leave everything blank (no build command needed — it's plain HTML/CSS/JS)
5. Deploy. You'll get a URL like `securetrack.pages.dev`

## 2. Set Up EmailJS (Free - Required for Email Reports)

EmailJS lets the app send emails directly from the browser with no backend server.

### Create Account
1. Go to https://www.emailjs.com/ and sign up (free tier = 200 emails/month)

### Add Email Service
2. In EmailJS dashboard, go to **Email Services** → **Add New Service**
3. Choose **Gmail** → Connect your `myersgrouponline@gmail.com` account
4. Note the **Service ID** (looks like `service_xxxxxxx`)

### Create Email Template
5. Go to **Email Templates** → **Create New Template**
6. Set these fields:

**Subject:**
```
{{subject}}
```

**Body (use the "Code Editor" tab and paste this):**
```
Shift Report from {{company_name}}
Employee: {{employee_name}} ({{employee_id}})
Date: {{shift_date}}

{{report}}
```

**To Email:**
```
{{to_email}}
```

7. Save the template. Note the **Template ID** (looks like `template_xxxxxxx`)

### Get Public Key
8. Go to **Account** → **General** tab
9. Copy your **Public Key**

### Enter in App
10. Log into SecureTrack as admin
11. Go to **Settings** tab
12. Enter your **Public Key**, **Service ID**, and **Template ID**
13. Click **Save EmailJS Config**

## 3. First Time App Setup

1. Open your Cloudflare Pages URL on the company phone
2. **Install as app**:
   - **Android**: Chrome menu (⋮) → "Add to Home Screen"
   - **iOS**: Safari share button → "Add to Home Screen"
3. Open the app — you'll see the first-time setup screen
4. Create your admin username and password
5. Log in as admin
6. **Add employees** in the Employees tab
7. **Add checkpoints** in the Checkpoints tab:
   - Physically go to each checkpoint location
   - Enter the name and ID
   - Tap "Capture Current GPS" while standing there
   - Set geofence radius (default 50m)
   - Save
8. Go to **Settings** → **Generate QR Codes**
9. Print the QR codes and mount them at each checkpoint

## 4. Daily Employee Usage

1. Open SecureTrack app
2. Log in with employee ID and password
3. Walk to each checkpoint → tap **Scan Checkpoint** → point camera at QR code
4. App verifies GPS location and logs the scan
5. At end of shift → tap **End Shift & Log Out**
6. Report is emailed to owner and saved on the phone

## Notes

- **Data is stored locally** on each phone. If you clear browser data, accounts/logs are lost.
- **GPS must be enabled** on the phone for geofencing to work.
- **Camera permission** is needed for QR scanning.
- Free EmailJS tier allows 200 emails/month. For 10 employees doing 1 shift/day, that's ~300/month. You may need the $10/mo plan.
