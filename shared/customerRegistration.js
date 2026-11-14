// Shared signup validation; bcrypt must never silently truncate.
export const PASSWORD_GUIDANCE='Use at least 8 characters with a letter and a number. No uppercase or special character required. Use a unique password.';
const common=new Set(['password1','password12','password123','password1234','qwerty123','abc12345','abcd1234','belfiore123','passwordpassword','password123456789','123456789012345','1234567890123456','qwertyuiopasdfgh','belfiorepassword','belfiore123456789','letmeinletmeinletmein','iloveyouiloveyou']);
export function customerPasswordError(password) {
  if(typeof password!=='string'||Array.from(password).length<8)return 'Use at least 8 characters.';
  if(new TextEncoder().encode(password).length>72)return 'Password must not exceed 72 UTF-8 bytes.';
  if(common.has(password.toLowerCase())||/^(.)\1+$/u.test(password))return 'Choose a less predictable password or a unique passphrase.';
  if(!/\p{L}/u.test(password)||!/[0-9]/.test(password))return 'Include at least one letter and one number.';
  return '';
}
export function registrationErrors(body={}) {
  const errors={};
  for(const field of ['firstName','lastName'])if(typeof body[field]!=='string'||!body[field].trim()||body[field].trim().length>100)errors[field]='Enter a name between 1 and 100 characters.';
  if(typeof body.email!=='string'||body.email.trim().length>254||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(body.email.trim()))errors.email='Enter a valid email address.';
  if(typeof body.phone!=='string'||body.phone.length>30||!/^[+0-9()\s-]+$/.test(body.phone)||!/^(09[0-9]{9}|\+639[0-9]{9}|639[0-9]{9})$/.test(body.phone.replace(/[()\s-]/g,'')))errors.phone='Enter a valid Philippine mobile number (09XXXXXXXXX or +639XXXXXXXXX).';
  const problem=customerPasswordError(body.password);if(problem)errors.password=problem;
  if(typeof body.confirmPassword!=='string'||body.password!==body.confirmPassword)errors.confirmPassword='Passwords must match.';
  return errors;
}
