#!/bin/bash
# Installs Groundwork on one small server in your own Google Cloud project, with https. About 20 US dollars a month.
# Run it in Google Cloud Shell:   bash groundwork-google.sh install 'YOUR DOWNLOAD LINK'
# A newer version later:          bash groundwork-google.sh update 'YOUR NEW DOWNLOAD LINK'
# To remove it again:             bash groundwork-google.sh remove
set -euo pipefail
ZONE=${ZONE:-us-central1-a}
REGION=${ZONE%-*}
PROJECT=${PROJECT:-$(gcloud config get-value project 2>/dev/null)}
[ -n "$PROJECT" ] && [ "$PROJECT" != "(unset)" ] || { echo "Choose a project first: gcloud config set project YOUR-PROJECT-ID"; exit 1; }
ROBOT="groundwork@$PROJECT.iam.gserviceaccount.com"
ROLES="container.admin compute.networkAdmin iam.serviceAccountAdmin iam.serviceAccountUser resourcemanager.projectIamAdmin"
g() { gcloud --project "$PROJECT" --quiet "$@"; }
there() { g "$@" >/dev/null 2>&1; }
make() {  # shows Google's own words only when something goes wrong
  local said
  said=$(g "$@" 2>&1) || { echo "$said"; echo "This step did not work: gcloud $*" | cut -c1-200; exit 1; }
}

if [ "${1:-}" = remove ]; then
  echo "This deletes the Groundwork server in project $PROJECT with its accounts and records."
  echo "First delete your environments in the app. Without the records, Groundwork can't delete them any more."
  read -r -p "Type the project id to go on: " answer
  [ "$answer" = "$PROJECT" ] || { echo "Nothing was deleted."; exit 1; }
  if there compute instances describe groundwork --zone "$ZONE"; then g compute instances delete groundwork --zone "$ZONE" --delete-disks=all; fi
  for rule in groundwork-web groundwork-admin; do
    if there compute firewall-rules describe "$rule"; then g compute firewall-rules delete "$rule"; fi
  done
  if there compute addresses describe groundwork --region "$REGION"; then g compute addresses delete groundwork --region "$REGION"; fi
  if there compute networks subnets describe groundwork --region "$REGION"; then g compute networks subnets delete groundwork --region "$REGION"; fi
  if there compute networks describe groundwork; then g compute networks delete groundwork; fi
  if there iam service-accounts describe "$ROBOT"; then
    for role in $ROLES; do g projects remove-iam-policy-binding "$PROJECT" --member "serviceAccount:$ROBOT" --role "roles/$role" --condition=None >/dev/null 2>&1 || true; done
    g iam service-accounts delete "$ROBOT"
  fi
  echo "Groundwork is removed."
  exit 0
fi

LINK=${2:-}
if ! [[ "${1:-}" =~ ^(install|update)$ ]] || ! [[ "$LINK" =~ ^https://[^[:space:]\'\"]+/[0-9a-f]{64}\.tar ]]; then
  echo "Use it like this, with the whole link from our email between the quotes:"; echo "  bash groundwork-google.sh install 'https://...'"; exit 1
fi
if [ "$1" = update ]; then
  g compute ssh groundwork --zone "$ZONE" --tunnel-through-iap --command "sudo /opt/groundwork/server.sh update '$LINK'"
  exit 0
fi
if there compute instances describe groundwork --zone "$ZONE"; then echo "There is already a Groundwork server in this project."; exit 1; fi

echo "Installing Groundwork in project $PROJECT, zone $ZONE. This takes about 5 minutes."
echo "1 of 4  Turning on the Google services"
make services enable compute.googleapis.com container.googleapis.com iam.googleapis.com cloudresourcemanager.googleapis.com
echo "2 of 4  Making the account that Groundwork uses to build"
there iam service-accounts describe "$ROBOT" || make iam service-accounts create groundwork --display-name Groundwork
for role in $ROLES; do
  for try in 1 2 3 4 5 6; do  # a new account is not known everywhere at once
    g projects add-iam-policy-binding "$PROJECT" --member "serviceAccount:$ROBOT" --role "roles/$role" --condition=None >/dev/null 2>&1 && break
    [ "$try" -lt 6 ] || { echo "You need the Owner role on this project."; exit 1; }
    sleep 5
  done
done
echo "3 of 4  Making the network and the server"
there compute networks describe groundwork || make compute networks create groundwork --subnet-mode=custom
there compute networks subnets describe groundwork --region "$REGION" || make compute networks subnets create groundwork --network groundwork --region "$REGION" --range 10.99.0.0/26
there compute addresses describe groundwork --region "$REGION" || make compute addresses create groundwork --region "$REGION"
IP=$(g compute addresses describe groundwork --region "$REGION" --format='value(address)')
there compute firewall-rules describe groundwork-web || make compute firewall-rules create groundwork-web --network groundwork --allow tcp:80,tcp:443 --target-tags groundwork
# For updates: only through Google's own sign-in (IAP), not from the internet.
there compute firewall-rules describe groundwork-admin || make compute firewall-rules create groundwork-admin --network groundwork --allow tcp:22 --source-ranges 35.235.240.0/20 --target-tags groundwork
CODE=$(od -An -tx1 -N16 /dev/urandom | tr -d ' \n')
FILE=$(mktemp)
trap 'rm -f "$FILE"' EXIT
{
  cat <<'END-OF-FILE'
#!/bin/bash
# Google runs this at every start. The work is done only once.
[ -e /opt/groundwork/started ] && exit 0
mkdir -p /opt/groundwork && cd /opt/groundwork && touch started
END-OF-FILE
  printf "(umask 077; cat > settings) <<'END-OF-FILE'\nIP='%s'\nLINK='%s'\nDISK=/dev/disk/by-id/google-data\nTEMPLATE=''\nCODE='%s'\nEND-OF-FILE\n" "$IP" "$LINK" "$CODE"
  cat <<'END-OF-FILE'
cat > report.sh <<'END-OF-REPORT'
tell_google() { curl -fsS --retry 5 -X PUT -H 'Metadata-Flavor: Google' --data "$1" http://169.254.169.254/computeMetadata/v1/instance/guest-attributes/groundwork/result; }
report_ok() { tell_google ready; }
report_bad() { tell_google "$1"; }
END-OF-REPORT
echo 'IyEvYmluL2Jhc2gKIyBJbnN0YWxscyBHcm91bmR3b3JrIHdpdGggaHR0cHMgb24gYSBuZXcgc2VydmVyLiBUaGUgc2FtZSBmaWxlIGlzIHVzZWQgb24gQVdTLCBBenVyZSBhbmQgR29vZ2xlIENsb3VkLgojIFNldHRpbmdzIGFyZSBpbiAvb3B0L2dyb3VuZHdvcmsvc2V0dGluZ3M6IElQLCBMSU5LLCBESVNLLCBURU1QTEFURSAoQVdTIG9ubHkpLCBDT0RFIChlbXB0eTogbWFkZSBoZXJlKS4KIyBUaGUgY2xvdWQncyBvd24gcGFydCBnaXZlcyByZXBvcnRfb2sgYW5kIHJlcG9ydF9iYWQuCiMgICBzZXJ2ZXIuc2ggaW5zdGFsbCAgICAgICAgICBmaXJzdCBzdGFydAojICAgc2VydmVyLnNoIHVwZGF0ZSAnTElOSycgICAgYSBuZXdlciB2ZXJzaW9uOyBhY2NvdW50cyBhbmQgcmVjb3JkcyBzdGF5CnNldCAtRWV1byBwaXBlZmFpbApjZCAvb3B0L2dyb3VuZHdvcmsKLiAuL3NldHRpbmdzCi4gLi9yZXBvcnQuc2gKQ0FERFk9cHVibGljLmVjci5hd3MvZG9ja2VyL2xpYnJhcnkvY2FkZHk6Mi4xMS45CnN0ZXA9InN0YXJ0Igp0cmFwICd0cmFwIC0gRVJSOyByZXBvcnRfYmFkICJHcm91bmR3b3JrIGNvdWxkIG5vdCBmaW5pc2ggdGhpcyBzdGVwOiAkc3RlcCI7IGV4aXQgMScgRVJSCgpmZXRjaCgpIHsKICBzdGVwPSJkb3dubG9hZCBHcm91bmR3b3JrLiBUaGUgZG93bmxvYWQgbGluayBtYXkgYmUgdG9vIG9sZC4gQXNrIGZvciBhIG5ldyBvbmUiCiAgY3VybCAtZnNTIC0tcmV0cnkgNSAtLXJldHJ5LWRlbGF5IDUgLW8gaW1hZ2UudGFyICIkMSIKICBzdGVwPSJjaGVjayB0aGUgZG93bmxvYWQiCiAgIyBUaGUgbmFtZSBpbiB0aGUgbGluayBob2xkcyB0aGUgY2hlY2tzdW0sIHNvIGEgZGFtYWdlZCBvciBjaGFuZ2VkIGZpbGUgaXMgcmVmdXNlZC4KICBzdW09JChlY2hvICIkMSIgfCBzZWQgLUUgJ3MjLiovKFswLTlhLWZdezY0fSlcLnRhci4qI1wxIycpCiAgZWNobyAiJHN1bSAgaW1hZ2UudGFyIiB8IHNoYTI1NnN1bSAtYyAtLXF1aWV0CiAgc3RlcD0idW5wYWNrIEdyb3VuZHdvcmsiCiAgZG9ja2VyIGxvYWQgLXEgLWkgaW1hZ2UudGFyCiAgcm0gLWYgaW1hZ2UudGFyCn0KCnN0YXJ0X2FwcCgpIHsKICBzdGVwPSJzdGFydCBHcm91bmR3b3JrIgogICMgT3BlbnMgdGhlIHNhdmVkIEFJIGtleS4gSXQgaXMgbm90IG9uIHRoZSBkYXRhIGRpc2ssIHNvIGEgY29weSBvZiB0aGF0IGRpc2sgYWxvbmUgZG9lc24ndCBnaXZlIHRoZSBrZXkgYXdheS4KICBncmVwIC1xICdeR1JPVU5EV09SS19TRUNSRVRfS0VZPScgYXBwLmVudiB8fCBlY2hvICJHUk9VTkRXT1JLX1NFQ1JFVF9LRVk9JChvZCAtQW4gLXR4MSAtTjMyIC9kZXYvdXJhbmRvbSB8IHRyIC1kICcgXG4nKSIgPj4gYXBwLmVudgogIGRvY2tlciBybSAtZiBncm91bmR3b3JrID4vZGV2L251bGwgMj4mMSB8fCB0cnVlCiAgIyBPbmx5IENhZGR5IGNhbiByZWFjaCB0aGUgYXBwLCBzbyBpdHMgd29yZCBhYm91dCB0aGUgdmlzaXRvcidzIGFkZHJlc3MgY2FuIGJlIHRydXN0ZWQuCiAgZG9ja2VyIHJ1biAtZCAtLW5hbWUgZ3JvdW5kd29yayAtLW5ldHdvcmsgZ3JvdW5kd29yayAtLXJlc3RhcnQgdW5sZXNzLXN0b3BwZWQgLS1pbml0IC0tc3RvcC10aW1lb3V0IDMwIFwKICAgIC0tY2FwLWRyb3AgQUxMIC0tc2VjdXJpdHktb3B0IG5vLW5ldy1wcml2aWxlZ2VzOnRydWUgLXYgL2RhdGEvZ3JvdW5kd29yazovZGF0YSAtLWVudi1maWxlIGFwcC5lbnYgZ3JvdW5kd29yayA+L2Rldi9udWxsCiAgIyBBZnRlciBhIHBvd2VyIGN1dCBEb2NrZXIgY2FuIGZvcmdldCB0aGF0IGEgbmV3IGNvbnRhaW5lciB3YXMgcnVubmluZy4gVGhpcyBzdGFydHMgYm90aCBhdCBldmVyeSBib290LgogIGNhdCA+IC9ldGMvc3lzdGVtZC9zeXN0ZW0vZ3JvdW5kd29yay5zZXJ2aWNlIDw8J0VORCcKW1VuaXRdClJlcXVpcmVzPWRvY2tlci5zZXJ2aWNlCkFmdGVyPWRvY2tlci5zZXJ2aWNlCltTZXJ2aWNlXQpUeXBlPW9uZXNob3QKRXhlY1N0YXJ0PS91c3IvYmluL2RvY2tlciBzdGFydCBncm91bmR3b3JrIGNhZGR5CltJbnN0YWxsXQpXYW50ZWRCeT1tdWx0aS11c2VyLnRhcmdldApFTkQKICBzeXN0ZW1jdGwgZGFlbW9uLXJlbG9hZCAmJiBzeXN0ZW1jdGwgZW5hYmxlIC1xIGdyb3VuZHdvcmsKICBzeW5jCn0KCndhaXRfcmVhZHkoKSB7CiAgc3RlcD0iZ2V0IHRoZSBodHRwcyBjZXJ0aWZpY2F0ZSBhbmQgb3BlbiB0aGUgcGFnZSIKICBmb3IgXyBpbiAkKHNlcSAxMDApOyBkbwogICAgaWYgY3VybCAtZnMgLW0gNSAtbyAvZGV2L251bGwgLS1jb25uZWN0LXRvICI6OjEyNy4wLjAuMToiICJodHRwczovLyRJUC9hcGkvaGVhbHRoIjsgdGhlbiByZXR1cm4gMDsgZmkKICAgIHNsZWVwIDUKICBkb25lCiAgZG9ja2VyIGxvZ3MgLS10YWlsIDUgY2FkZHkgMj4mMSB8IGN1dCAtYzEtNDAwIHx8IHRydWUKICByZXR1cm4gMQp9CgppZiBbICIkMSIgPSB1cGRhdGUgXTsgdGhlbgogIGZldGNoICIkMiI7IHN0YXJ0X2FwcDsgd2FpdF9yZWFkeTsgZWNobyAiR3JvdW5kd29yayBpcyB1cGRhdGVkLiI7IGV4aXQgMApmaQoKc3RlcD0icHJlcGFyZSB0aGUgc2VydmVyIgpmYWxsb2NhdGUgLWwgMkcgL3N3YXAgJiYgY2htb2QgNjAwIC9zd2FwICYmIG1rc3dhcCAvc3dhcCA+L2Rldi9udWxsICYmIHN3YXBvbiAvc3dhcCAmJiBlY2hvICcvc3dhcCBub25lIHN3YXAgc3cgMCAwJyA+PiAvZXRjL2ZzdGFiCnN0ZXA9Imluc3RhbGwgRG9ja2VyIgppZiBjb21tYW5kIC12IGRuZiA+L2Rldi9udWxsOyB0aGVuIGRuZiBpbnN0YWxsIC15IC1xIGRvY2tlcgplbHNlIGV4cG9ydCBERUJJQU5fRlJPTlRFTkQ9bm9uaW50ZXJhY3RpdmU7IGFwdC1nZXQgLW8gRFBrZzo6TG9jazo6VGltZW91dD0zMDAgdXBkYXRlIC1xOyBhcHQtZ2V0IC1vIERQa2c6OkxvY2s6OlRpbWVvdXQ9MzAwIGluc3RhbGwgLXkgLXEgZG9ja2VyLmlvOyBmaQoKc3RlcD0icHJlcGFyZSB0aGUgZGF0YSBkaXNrIgpmb3IgXyBpbiAkKHNlcSA2MCk7IGRvIFsgLWIgIiRESVNLIiBdICYmIGJyZWFrOyBzbGVlcCA1OyBkb25lCiMgQSBkaXNrIHRoYXQgYWxyZWFkeSBob2xkcyBkYXRhLCBzdWNoIGFzIGEgcmVzdG9yZWQgYmFja3VwLCBpcyBrZXB0IGFzIGl0IGlzLgpibGtpZCAiJERJU0siID4vZGV2L251bGwgfHwgbWtmcy5leHQ0IC1xICIkRElTSyIKbWtkaXIgLXAgL2RhdGEKZWNobyAiVVVJRD0kKGJsa2lkIC1zIFVVSUQgLW8gdmFsdWUgIiRESVNLIikgL2RhdGEgZXh0NCBkZWZhdWx0cyxub2ZhaWwgMCAyIiA+PiAvZXRjL2ZzdGFiCm1vdW50IC9kYXRhCm1rZGlyIC1wIC9kYXRhL2dyb3VuZHdvcmsgL2RhdGEvY2FkZHkgJiYgY2hvd24gMTAwMDEgL2RhdGEvZ3JvdW5kd29yayAmJiBjaG1vZCA3MDAgL2RhdGEvZ3JvdW5kd29yawojIERvY2tlciBtdXN0IG5vdCBzdGFydCB0aGUgYXBwIGJlZm9yZSBpdHMgZGF0YSBpcyB0aGVyZS4KbWtkaXIgLXAgL2V0Yy9zeXN0ZW1kL3N5c3RlbS9kb2NrZXIuc2VydmljZS5kCnByaW50ZiAnW1VuaXRdXG5SZXF1aXJlc01vdW50c0Zvcj0vZGF0YVxuJyA+IC9ldGMvc3lzdGVtZC9zeXN0ZW0vZG9ja2VyLnNlcnZpY2UuZC9kYXRhLmNvbmYKc3lzdGVtY3RsIGRhZW1vbi1yZWxvYWQgJiYgc3lzdGVtY3RsIGVuYWJsZSBkb2NrZXIgJiYgc3lzdGVtY3RsIHJlc3RhcnQgZG9ja2VyCgpmZXRjaCAiJExJTksiClsgLW4gIiRDT0RFIiBdIHx8IENPREU9JChvZCAtQW4gLXR4MSAtTjE2IC9kZXYvdXJhbmRvbSB8IHRyIC1kICcgXG4nKQp1bWFzayAwNzcKY2F0ID4gYXBwLmVudiA8PEVORApHUk9VTkRXT1JLX1BBU1NXT1JEPSRDT0RFCkdST1VORFdPUktfSFRUUFM9MQpHUk9VTkRXT1JLX0hPU1RTPSRJUApHUk9VTkRXT1JLX1RFTVBMQVRFX1VSTD0kVEVNUExBVEUKRk9SV0FSREVEX0FMTE9XX0lQUz0qCkVORAp1bWFzayAwMjIKIyBkZWZhdWx0X3NuaTogYnJvd3NlcnMgZG9uJ3Qgc2VuZCBhIG5hbWUgd2hlbiB0aGUgYWRkcmVzcyBpcyBhIG51bWJlci4KY2F0ID4gQ2FkZHlmaWxlIDw8RU5ECnsKICBkZWZhdWx0X3NuaSAkSVAKfQpodHRwczovLyRJUCB7CiAgdGxzIHsKICAgIGlzc3VlciBhY21lIHsKICAgICAgcHJvZmlsZSBzaG9ydGxpdmVkCiAgICB9CiAgfQogIHJldmVyc2VfcHJveHkgZ3JvdW5kd29yazo4MDgwCn0KRU5ECmRvY2tlciBuZXR3b3JrIGNyZWF0ZSBncm91bmR3b3JrID4vZGV2L251bGwKc3RhcnRfYXBwCnN0ZXA9InN0YXJ0IHRoZSBodHRwcyBwYXJ0Igpkb2NrZXIgcnVuIC1kIC0tbmFtZSBjYWRkeSAtLW5ldHdvcmsgZ3JvdW5kd29yayAtLXJlc3RhcnQgdW5sZXNzLXN0b3BwZWQgLXAgODA6ODAgLXAgNDQzOjQ0MyBcCiAgLXYgL29wdC9ncm91bmR3b3JrL0NhZGR5ZmlsZTovZXRjL2NhZGR5L0NhZGR5ZmlsZTpybyAtdiAvZGF0YS9jYWRkeTovZGF0YSAiJENBRERZIiA+L2Rldi9udWxsCndhaXRfcmVhZHkKc3luYwpyZXBvcnRfb2sgImh0dHBzOi8vJElQL3NldHVwIyRDT0RFIgo=' | base64 -d > server.sh
chmod 700 server.sh report.sh
./server.sh install
END-OF-FILE
} > "$FILE"
make compute instances create groundwork --zone "$ZONE" --machine-type e2-small --subnet groundwork --address "$IP" --tags groundwork \
  --image-family ubuntu-2404-lts-amd64 --image-project ubuntu-os-cloud --boot-disk-size 20GB --boot-disk-type pd-balanced \
  --create-disk name=groundwork-data,device-name=data,size=10GB,type=pd-balanced,auto-delete=no \
  --service-account "$ROBOT" --scopes cloud-platform --shielded-secure-boot \
  --metadata enable-guest-attributes=TRUE,block-project-ssh-keys=TRUE --metadata-from-file startup-script="$FILE"
echo "4 of 4  Waiting until the page opens"
said=""
for _ in $(seq 120); do
  said=$(g compute instances get-guest-attributes groundwork --zone "$ZONE" --query-path groundwork/result --format='value(value)' 2>/dev/null || true)
  [ -z "$said" ] || break
  sleep 8
done
# The link and the code are not needed there any more.
make compute instances remove-metadata groundwork --zone "$ZONE" --keys startup-script
if [ "$said" != ready ]; then echo "${said:-The server did not answer in time.}"; echo "Send us this message. To clean up: bash groundwork-google.sh remove"; exit 1; fi
echo
echo "Groundwork is ready. Open this link and create your account:"
echo "  https://$IP/setup#$CODE"
