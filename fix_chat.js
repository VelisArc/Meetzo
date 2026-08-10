const fs = require('fs');
let code = fs.readFileSync('meetzo/src/app/chat/page.tsx', 'utf8');

const replacement = `
  const loadPartnerProfiles = useCallback(async () => {
    setLoading(true);
    const map = new Map<string, UserProfile>();
    for (const match of matches) {
      const partnerId = match.users.find((id) => id !== user!.uid);
      if (partnerId) {
        const partnerProfile = await getProfile(partnerId);
        if (partnerProfile) map.set(match.id, partnerProfile);
      }
    }
    setPartnerProfiles(map);
    setLoading(false);
  }, [user, matches]);

  useEffect(() => {
    if (!user || matches.length === 0) {
      setLoading(false);
      return;
    }
    loadPartnerProfiles();
  }, [user, matches, loadPartnerProfiles]);
`;

code = code.replace(/  useEffect\(\(\) => \{\n    if \(\!user \|\| matches\.length === 0\) \{\n      setLoading\(false\);\n      return;\n    \}\n    loadPartnerProfiles\(\);\n  \}, \[user, matches\]\);\n\n  const loadPartnerProfiles = async \(\) => \{[\s\S]*?  \};\n/, replacement);

fs.writeFileSync('meetzo/src/app/chat/page.tsx', code);
