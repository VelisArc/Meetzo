const fs = require('fs');
let code = fs.readFileSync('meetzo/src/app/page.tsx', 'utf8');

const loadProfilesCode = `
  const loadProfiles = useCallback(async () => {
    setLoading(true);
    try {
      const results = await discoverProfiles(user!.uid, {
        gender: profile?.lookingFor || "everyone",
        minAge: 18,
        maxAge: 65,
      });
      setProfiles(results);
    } catch (err) {
      console.error("Failed to load profiles:", err);
    }
    setLoading(false);
  }, [user, profile?.lookingFor]);

  useEffect(() => {
    if (!user) return;
    loadProfiles();
  }, [user, loadProfiles]);
`;

code = code.replace(/  useEffect\(\(\) => \{\n    if \(\!user\) return;\n    loadProfiles\(\);\n  \}, \[user, profile\?\.gender, profile\?\.lookingFor\]\);\n\n  const loadProfiles = useCallback\(async \(\) => \{[\s\S]*?  \}, \[user, profile\?\.gender, profile\?\.lookingFor\]\);\n/, loadProfilesCode);

fs.writeFileSync('meetzo/src/app/page.tsx', code);
